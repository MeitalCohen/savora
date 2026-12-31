import type { AccessStatus, ImportStage, SourceType } from "@/generated/prisma/enums";

import type { RecipeFormValues } from "@/server/recipes/schema";
import { prisma } from "@/server/db";
import { logActivity } from "@/server/activity/service";
import {
  dispatchBotImportEvent,
  type BotImportEventPublisher,
} from "@/server/events/service";
import { recipeImageBytesToDataUrl } from "@/server/recipes/image";
import { createRecipe } from "@/server/recipes/service";

import { parseRecipeCaption, type CaptionParse } from "./caption-parser";
import { buildDraftValues, extractRecipeImageUrl, normalizeLanguage } from "./draft";
import { isBlockedFailure, ImportFailure, toImportFailure } from "./errors";
import { fetchHtml, fetchImage, type FetchLike } from "./fetcher";
import { extractRecipeJsonLd } from "./jsonld";
import { extractRecipeMicrodata } from "./microdata";
import { extractHtmlLang, extractReadableText } from "./readable";
import {
  fetchFacebookAuthorComments,
  fetchFacebookSource,
  isFacebookUrl,
} from "./sources/facebook";
import type { SourceComment, SourceContent } from "./sources/types";
import { validateImportUrl } from "./url-guard";

/**
 * Import pipeline orchestration — framework-free on purpose.
 *
 * Two entry points call this: the website (via `after()` in a Server Action) and the worker
 * loop (`npm run worker`) that recovers jobs a crash left behind. The `updateMany` claim below
 * makes that safe: only one caller can transition a job into RUNNING, so the two paths can
 * never process the same job twice.
 *
 * Source resolution is dispatched by platform:
 * - facebook.com -> Facebook adapter -> caption, then the post author's comments, then a recipe
 *   link the author published. If none contains a recipe the job fails with RECIPE_NOT_FOUND.
 * - anything else -> generic webpage adapter -> Schema.org JSON-LD
 * Both then save a NEEDS_REVIEW draft through the same recipe domain service.
 */

export type ImportDeps = {
  fetchImpl?: FetchLike;
  now?: () => Date;
  /** Bot event publishing is injectable so tests never need a live RabbitMQ broker. */
  botEventPublisher?: BotImportEventPublisher;
};

export type ProcessOptions = {
  /** Accept a RUNNING job whose last update is older than this (worker crash recovery). */
  allowStaleMs?: number;
};

type StageAdvance = (stage: ImportStage) => Promise<void>;

type DraftSource = {
  title: string;
  author: string | null;
  sourceType: SourceType;
  externalId: string | null;
  accessStatus: AccessStatus;
};

type ResolvedDraft = {
  values: RecipeFormValues;
  source: DraftSource;
  warnings: string[];
};

type Evidence = Record<string, unknown>;

export async function processImportJob(
  jobId: string,
  options: ProcessOptions = {},
  deps: ImportDeps = {},
): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const staleBefore = options.allowStaleMs ? new Date(now().getTime() - options.allowStaleMs) : null;

  const claimed = await prisma.importJob.updateMany({
    where: {
      id: jobId,
      OR: [
        { status: "QUEUED" },
        ...(staleBefore ? [{ status: "RUNNING" as const, updatedAt: { lt: staleBefore } }] : []),
      ],
    },
    data: { status: "RUNNING", stage: "VALIDATE_URL", errorCode: null, errorMessage: null },
  });

  if (claimed.count === 0) return;

  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    select: { id: true, ownerId: true, submittedUrl: true, inputChannel: true },
  });
  if (!job) return;

  const evidence: Record<string, unknown> = { submittedUrl: job.submittedUrl };
  let stage: ImportStage = "VALIDATE_URL";

  const advance = async (next: ImportStage): Promise<void> => {
    stage = next;
    await prisma.importJob.update({
      where: { id: jobId },
      data: { stage, extractionJson: JSON.stringify(evidence) },
    });
  };

  try {
    const resolved = await resolveDraft(job.submittedUrl, deps, advance, evidence);

    await advance("SAVE_DRAFT");
    const recipeId = await createRecipe(job.ownerId, resolved.values, { id: job.id });

    await prisma.recipe.update({
      where: { id: recipeId },
      data: {
        extractionJson: JSON.stringify({
          method: evidence.method ?? "JSONLD",
          sourceUrl: resolved.values.sourceUrl,
          warnings: resolved.warnings,
          extracted: evidence.extracted ?? null,
        }),
      },
    });

    // Provenance on the source row: which page, what it was called, who wrote it, how readable.
    await prisma.recipeSource.updateMany({
      where: { recipeId },
      data: {
        sourceType: resolved.source.sourceType,
        externalId: resolved.source.externalId,
        accessStatus: resolved.source.accessStatus,
        sourceTitle: resolved.source.title,
        sourceAuthor: resolved.source.author,
      },
    });

    await prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: "COMPLETED",
        stage: "DONE",
        recipeId,
        completedAt: now(),
        errorCode: null,
        errorMessage: null,
        extractionJson: JSON.stringify(evidence),
      },
    });
    await logActivity({
      userId: job.ownerId,
      action: "IMPORT_COMPLETED",
      targetType: "recipe",
      targetId: recipeId,
      targetLabel: resolved.values.title,
      metadata: { jobId, channel: job.inputChannel },
    });
    await notifyImportFinished(jobId, deps, now);
  } catch (error) {
    const failure = toImportFailure(error, stage);

    await prisma.importJob
      .update({
        where: { id: jobId },
        data: {
          status: isBlockedFailure(failure.code) ? "BLOCKED" : "FAILED",
          stage: failure.stage,
          errorCode: failure.code,
          errorMessage: failure.message,
          completedAt: now(),
          extractionJson: JSON.stringify(evidence),
        },
      })
      .catch(() => {
        // If even this write fails the job stays RUNNING and the worker reclaims it as stale.
      });
    await logActivity({
      userId: job.ownerId,
      action: "IMPORT_FAILED",
      targetType: "import",
      targetId: jobId,
      targetLabel: job.submittedUrl,
      metadata: {
        jobId,
        channel: job.inputChannel,
        status: isBlockedFailure(failure.code) ? "BLOCKED" : "FAILED",
        errorCode: failure.code,
        errorMessage: failure.message,
      },
    });
    await notifyImportFinished(jobId, deps, now);
  }
}

/** Best-effort bot event publish after a job reaches a terminal status. Never fails the job. */
async function notifyImportFinished(
  jobId: string,
  deps: ImportDeps,
  now: () => Date,
): Promise<void> {
  try {
    await dispatchBotImportEvent(jobId, {
      publish: deps.botEventPublisher,
      now: now(),
    });
  } catch (error) {
    console.error(`[import] bot event dispatch for job ${jobId} failed outside the dispatcher`, error);
  }
}

async function resolveDraft(
  submittedUrl: string,
  deps: ImportDeps,
  advance: StageAdvance,
  evidence: Evidence,
): Promise<ResolvedDraft> {
  const validated = validateImportUrl(submittedUrl);
  if (!validated.ok) throw new ImportFailure(validated.code, "VALIDATE_URL");

  return isFacebookUrl(validated.url)
    ? resolveFacebookDraft(submittedUrl, deps, advance, evidence)
    : resolveWebpageDraft(submittedUrl, deps, advance, evidence);
}

async function resolveWebpageDraft(
  submittedUrl: string,
  deps: ImportDeps,
  advance: StageAdvance,
  evidence: Evidence,
): Promise<ResolvedDraft> {
  await advance("FETCH_SOURCE");
  const page = await fetchHtml(submittedUrl, { fetchImpl: deps.fetchImpl });

  await advance("EXTRACT");
  const readable = extractReadableText(page.html);
  const jsonLd = extractRecipeJsonLd(page.html);
  const microdata = extractRecipeMicrodata(page.html);
  const htmlLang = extractHtmlLang(page.html);

  Object.assign(evidence, {
    finalUrl: page.finalUrl,
    httpStatus: page.status,
    contentType: page.contentType,
    bytes: page.bytes,
    redirects: page.redirects,
    pageTitle: readable.title,
    textLength: readable.text.length,
    // Kept as evidence for the future AI stage; never used to invent fields.
    textExcerpt: readable.text.slice(0, 2_000),
    jsonLdScripts: jsonLd.scriptCount,
    jsonLdRecipes: jsonLd.recipeNodeCount,
    microdataRecipes: microdata.recipeNodeCount,
  });

  // 1. Structured data: JSON-LD first (exact), then Schema.org microdata/RDFa.
  const structured = jsonLd.recipe ?? microdata.recipe;
  if (structured) {
    const draft = buildDraftValues({
      recipe: structured,
      pageTitle: readable.title,
      pageUrl: page.finalUrl,
      htmlLang,
    });

    if (draft) {
      Object.assign(evidence, {
        method: jsonLd.recipe ? "JSONLD" : "MICRODATA",
        warnings: draft.warnings,
        author: draft.author,
        ingredientCount: draft.counts.ingredients,
        stepCount: draft.counts.steps,
        extracted: structured,
      });

      await attachImportedImage(
        draft.values,
        extractRecipeImageUrl({ html: page.html, recipe: structured, pageUrl: page.finalUrl }),
        deps,
        evidence,
      );

      return {
        values: draft.values,
        source: {
          title: draft.values.title,
          author: draft.author,
          sourceType: "RECIPE_WEBPAGE",
          externalId: null,
          accessStatus: "SUCCESS",
        },
        warnings: draft.warnings,
      };
    }
  }

  // 2. Many recipe sites publish no structured data at all. The visible page text is already
  //    extracted (article/main first); the same deterministic parser used for captions picks up
  //    "מצרכים" / "Ingredients" sections. Nothing is invented, and the draft is NEEDS_REVIEW.
  let parsed = parseRecipeCaption(readable.text);
  let usedText = readable.text;
  let textScope: "main" | "body" = "main";

  // Some themes put comments or a sidebar in the first <article> and the recipe elsewhere.
  // If the preferred scope yields nothing, try the whole (noise-stripped) body.
  if (!parsed) {
    const bodyReadable = extractReadableText(page.html, undefined, "body");
    if (bodyReadable.text !== readable.text) {
      const bodyParsed = parseRecipeCaption(bodyReadable.text);
      if (bodyParsed) {
        parsed = bodyParsed;
        usedText = bodyReadable.text;
        textScope = "body";
      }
    }
  }

  if (parsed) {
    const pageTitle = (readable.title ?? parsed.title).trim().slice(0, 200);
    const title = pageTitle !== "" ? pageTitle : "מתכון מייבוא";
    const warnings = parsed.warnings;

    Object.assign(evidence, {
      method: "PAGE_TEXT",
      textScope,
      textLength: usedText.length,
      textExcerpt: usedText.slice(0, 2_000),
      sections: parsed.sections,
      ingredientCount: parsed.ingredients.length,
      stepCount: parsed.steps.length,
      warnings,
    });

    const values: RecipeFormValues = {
      title,
      description: parsed.description,
      status: "NEEDS_REVIEW",
      language: htmlLang ? normalizeLanguage(null, htmlLang) : parsed.language,
      prepTime: "",
      cookTime: "",
      totalTime: "",
      servings: "",
      difficulty: "",
      notes: "",
      sourceUrl: page.finalUrl,
      imageData: "",
      removeImage: false,
      categoryId: "",
      newCategoryName: "",
      ingredients: parsed.ingredients,
      steps: parsed.steps,
    };
    await attachImportedImage(
      values,
      extractRecipeImageUrl({ html: page.html, recipe: null, pageUrl: page.finalUrl }),
      deps,
      evidence,
    );

    return {
      values,
      source: {
        title,
        author: null,
        sourceType: "RECIPE_WEBPAGE",
        externalId: null,
        accessStatus: "SUCCESS",
      },
      warnings,
    };
  }

  throw new ImportFailure("NO_STRUCTURED_RECIPE", "EXTRACT");
}

async function resolveFacebookDraft(
  submittedUrl: string,
  deps: ImportDeps,
  advance: StageAdvance,
  evidence: Evidence,
): Promise<ResolvedDraft> {
  await advance("FETCH_SOURCE");
  const content = await fetchFacebookSource(submittedUrl, { fetchImpl: deps.fetchImpl });

  await advance("EXTRACT");
  Object.assign(evidence, {
    platform: content.platform,
    finalUrl: content.finalUrl,
    sourceType: content.sourceType,
    externalId: content.externalId,
    accessStatus: content.accessStatus,
    author: content.author,
    captionLength: content.text.length,
    captionExcerpt: content.text.slice(0, 2_000),
    captionLinks: content.links,
    visibleCommentCount: content.visibleCommentCount ?? 0,
    authorCommentCount: content.authorComments?.length ?? 0,
    authorAliases: content.authorAliases ?? [],
    commentsUrl: content.commentsUrl ?? null,
  });

  // 1. Caption: the video description / post text.
  const captionParsed = parseRecipeCaption(content.text);
  if (captionParsed) {
    Object.assign(evidence, {
      method: "CAPTION",
      sections: captionParsed.sections,
      ingredientCount: captionParsed.ingredients.length,
      stepCount: captionParsed.steps.length,
      warnings: captionParsed.warnings,
    });

    return parsedDraft({
      parsed: captionParsed,
      text: content.text,
      sourceUrl: content.finalUrl,
      sourceType: content.sourceType,
      externalId: content.externalId,
      sourceAuthor: content.author,
      accessStatus: content.accessStatus,
    });
  }

  // 2. Comments written by the same account that published the post — a top-level comment or a
  //    nested reply. Anything else in the thread is ignored on purpose.
  await advance("FETCH_COMMENTS");
  const scan = await scanAuthorComments(content, deps, evidence);
  const comments = scan.comments;

  for (const comment of comments) {
    const parsed = parseRecipeCaption(comment.text);
    if (!parsed) continue;

    Object.assign(evidence, {
      method: "COMMENT",
      sections: parsed.sections,
      ingredientCount: parsed.ingredients.length,
      stepCount: parsed.steps.length,
      warnings: parsed.warnings,
      commentSource: {
        id: comment.id,
        author: comment.author,
        isReply: comment.isReply,
        excerpt: comment.text.slice(0, 500),
      },
    });

    return parsedDraft({
      parsed,
      text: comment.text,
      sourceUrl: content.finalUrl,
      sourceType: "COMMENT",
      externalId: content.externalId,
      sourceAuthor: comment.author ?? content.author,
      accessStatus: "SUCCESS",
    });
  }

  // A login wall / non-public post exposes neither a caption nor comments nor an owner name.
  const readable =
    content.text.trim().length > 0 ||
    (content.visibleCommentCount ?? 0) > 0 ||
    scan.visibleCount > 0 ||
    comments.length > 0 ||
    (content.authorAliases?.length ?? 0) > 0 ||
    scan.aliases.length > 0;

  if (!readable) throw new ImportFailure("CAPTION_UNAVAILABLE", "EXTRACT");

  // 3. A recipe link published by the author — in the caption or in one of their comments.
  await advance("DISCOVER_LINKS");
  const links = collectAuthorLinks(content, comments);
  const linkAttempts: string[] = [];

  if (links.length > 0) {
    Object.assign(evidence, {
      linkCandidates: links.map((link) => ({ url: link.url, origin: link.origin })),
    });
  }

  for (const link of links) {
    linkAttempts.push(link.url);
    const linked = await tryLinkedRecipe(link.url, deps);
    if (!linked) continue;

    Object.assign(evidence, linked.evidence, {
      method: link.origin === "COMMENT" ? "LINK_FROM_COMMENT" : "LINK_FROM_CAPTION",
      linkFallback: link.url,
      linkOrigin: link.origin,
      linkAttempts,
    });

    return { values: linked.values, source: linked.source, warnings: linked.warnings };
  }

  if (linkAttempts.length > 0) Object.assign(evidence, { linkAttempts });

  // 4. Nothing anywhere: the UI reports this as a "recipe not found" failure.
  throw new ImportFailure("RECIPE_NOT_FOUND", "DISCOVER_LINKS");
}

/** Follows the author's comments visible on the page, or fetches the page with a fuller thread. */
async function scanAuthorComments(
  content: SourceContent,
  deps: ImportDeps,
  evidence: Evidence,
): Promise<{ comments: SourceComment[]; visibleCount: number; aliases: string[] }> {
  let comments = content.authorComments ?? [];
  let visibleCount = content.visibleCommentCount ?? 0;
  let aliases = content.authorAliases ?? [];

  if (comments.length === 0 && content.commentsUrl) {
    try {
      const scan = await fetchFacebookAuthorComments({
        url: content.commentsUrl,
        aliases,
        fetchImpl: deps.fetchImpl,
      });
      comments = scan.comments;
      visibleCount = scan.visibleCount;
      aliases = scan.aliases;
      Object.assign(evidence, {
        commentPageUrl: content.commentsUrl,
        commentPageVisibleCount: scan.visibleCount,
        authorCommentCount: comments.length,
        authorAliases: aliases,
      });
    } catch (error) {
      Object.assign(evidence, {
        commentPageUrl: content.commentsUrl,
        commentFetchError: error instanceof Error ? error.message : "unknown",
      });
    }
  }

  if (comments.length > 0) {
    Object.assign(evidence, {
      authorCommentCount: comments.length,
      commentExcerpts: comments.slice(0, 5).map((comment) => ({
        author: comment.author,
        isReply: comment.isReply,
        excerpt: comment.text.slice(0, 500),
        links: comment.links,
      })),
    });
  }

  return { comments, visibleCount, aliases };
}

type AuthorLink = { url: string; origin: "CAPTION" | "COMMENT" };

/** External links the author published, caption first then their comments, deduped. */
function collectAuthorLinks(content: SourceContent, comments: SourceComment[]): AuthorLink[] {
  const links: AuthorLink[] = [];
  const seen = new Set<string>();

  const push = (url: string, origin: AuthorLink["origin"]): void => {
    if (seen.has(url)) return;
    seen.add(url);
    links.push({ url, origin });
  };

  for (const url of content.links) push(url, "CAPTION");
  for (const comment of comments) {
    for (const url of comment.links) push(url, "COMMENT");
  }

  return links.slice(0, 10);
}

function parsedDraft(options: {
  parsed: CaptionParse;
  text: string;
  sourceUrl: string;
  sourceType: SourceType;
  externalId: string | null;
  sourceAuthor: string | null;
  accessStatus: AccessStatus;
}): ResolvedDraft {
  const title = options.parsed.title !== "" ? options.parsed.title : firstLine(options.text);

  return {
    values: {
      title,
      description: options.parsed.description,
      status: "NEEDS_REVIEW",
      language: options.parsed.language,
      prepTime: "",
      cookTime: "",
      totalTime: "",
      servings: "",
      difficulty: "",
      notes: "",
      sourceUrl: options.sourceUrl,
      imageData: "",
      removeImage: false,
      categoryId: "",
      newCategoryName: "",
      ingredients: options.parsed.ingredients,
      steps: options.parsed.steps,
    },
    source: {
      title,
      author: options.sourceAuthor,
      sourceType: options.sourceType,
      externalId: options.externalId,
      accessStatus: options.accessStatus,
    },
    warnings: options.parsed.warnings,
  };
}

/** Follows one link discovered in a caption through the generic webpage extractor. */
async function tryLinkedRecipe(
  link: string,
  deps: ImportDeps,
): Promise<(ResolvedDraft & { evidence: Evidence }) | null> {
  try {
    const validated = validateImportUrl(link);
    if (!validated.ok) return null;

    const page = await fetchHtml(link, { fetchImpl: deps.fetchImpl });
    const jsonLd = extractRecipeJsonLd(page.html);
    if (!jsonLd.recipe) return null;

    const draft = buildDraftValues({
      recipe: jsonLd.recipe,
      pageTitle: extractReadableText(page.html).title,
      pageUrl: page.finalUrl,
      htmlLang: extractHtmlLang(page.html),
    });
    if (!draft) return null;

    const evidence: Evidence = {
      finalUrl: page.finalUrl,
      httpStatus: page.status,
      ingredientCount: draft.counts.ingredients,
      stepCount: draft.counts.steps,
      extracted: jsonLd.recipe,
    };
    await attachImportedImage(
      draft.values,
      extractRecipeImageUrl({ html: page.html, recipe: jsonLd.recipe, pageUrl: page.finalUrl }),
      deps,
      evidence,
    );

    return {
      values: draft.values,
      source: {
        title: draft.values.title,
        author: draft.author,
        sourceType: "RECIPE_WEBPAGE",
        externalId: null,
        accessStatus: "SUCCESS",
      },
      evidence,
      warnings: draft.warnings,
    };
  } catch {
    return null;
  }
}

/**
 * Best-effort download of the dish photo declared by the imported page. A missing or blocked
 * image never fails the import — the recipe is simply saved without a picture.
 */
async function attachImportedImage(
  values: RecipeFormValues,
  imageUrl: string | null,
  deps: ImportDeps,
  evidence: Evidence,
): Promise<void> {
  if (!imageUrl) return;
  Object.assign(evidence, { imageUrl });
  try {
    const fetched = await fetchImage(imageUrl, { fetchImpl: deps.fetchImpl });
    values.imageData = recipeImageBytesToDataUrl(fetched.bytes, fetched.contentType);
  } catch (error) {
    Object.assign(evidence, {
      imageFetchError: error instanceof Error ? error.message : "unknown",
    });
  }
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "") ?? ""
  );
}
