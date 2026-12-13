import type { AccessStatus, ImportStage, SourceType } from "@/generated/prisma/enums";

import type { RecipeFormValues } from "@/server/recipes/schema";
import { prisma } from "@/server/db";
import { createRecipe } from "@/server/recipes/service";

import { parseRecipeCaption } from "./caption-parser";
import { buildDraftValues } from "./draft";
import { isBlockedFailure, ImportFailure, toImportFailure } from "./errors";
import { fetchHtml, type FetchLike } from "./fetcher";
import { extractRecipeJsonLd } from "./jsonld";
import { extractHtmlLang, extractReadableText } from "./readable";
import { fetchFacebookSource, isFacebookUrl } from "./sources/facebook";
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
 * - facebook.com -> Facebook adapter (public caption) -> deterministic caption parser
 * - anything else -> generic webpage adapter -> Schema.org JSON-LD
 * Both then save a NEEDS_REVIEW draft through the same recipe domain service.
 */

export type ImportDeps = {
  fetchImpl?: FetchLike;
  now?: () => Date;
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
    select: { id: true, ownerId: true, submittedUrl: true },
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
    const recipeId = await createRecipe(job.ownerId, resolved.values);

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
  Object.assign(evidence, {
    method: "JSONLD",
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
  });

  if (!jsonLd.recipe) throw new ImportFailure("NO_STRUCTURED_RECIPE", "EXTRACT");

  const draft = buildDraftValues({
    recipe: jsonLd.recipe,
    pageTitle: readable.title,
    pageUrl: page.finalUrl,
    htmlLang: extractHtmlLang(page.html),
  });
  if (!draft) throw new ImportFailure("NO_STRUCTURED_RECIPE", "EXTRACT");

  Object.assign(evidence, {
    warnings: draft.warnings,
    author: draft.author,
    ingredientCount: draft.counts.ingredients,
    stepCount: draft.counts.steps,
    extracted: jsonLd.recipe,
  });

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
    method: "CAPTION",
    platform: content.platform,
    finalUrl: content.finalUrl,
    sourceType: content.sourceType,
    externalId: content.externalId,
    accessStatus: content.accessStatus,
    author: content.author,
    captionLength: content.text.length,
    captionExcerpt: content.text.slice(0, 2_000),
    captionLinks: content.links,
  });

  // No caption at all: the post is not public (login wall / friends-only).
  if (content.accessStatus !== "SUCCESS" || content.text.trim().length < 20) {
    throw new ImportFailure("CAPTION_UNAVAILABLE", "EXTRACT");
  }

  const parsed = parseRecipeCaption(content.text);

  if (parsed) {
    const title = parsed.title !== "" ? parsed.title : firstLine(content.text);
    const warnings = parsed.warnings;

    Object.assign(evidence, {
      sections: parsed.sections,
      ingredientCount: parsed.ingredients.length,
      stepCount: parsed.steps.length,
      warnings,
    });

    return {
      values: {
        title,
        description: parsed.description,
        status: "NEEDS_REVIEW",
        language: parsed.language,
        prepTime: "",
        cookTime: "",
        totalTime: "",
        servings: "",
        difficulty: "",
        notes: "",
        sourceUrl: content.finalUrl,
        ingredients: parsed.ingredients,
        steps: parsed.steps,
      },
      source: {
        title,
        author: content.author,
        sourceType: content.sourceType,
        externalId: content.externalId,
        accessStatus: content.accessStatus,
      },
      warnings,
    };
  }

  // No recognizable sections. Before falling back to raw text, try a link inside the caption
  // (creators often post the full recipe on their site) — the brief's link-discovery step.
  if (content.links.length > 0) {
    await advance("DISCOVER_LINKS");
    const linked = await tryLinkedRecipe(content.links[0], deps);
    if (linked) {
      Object.assign(evidence, linked.evidence, {
        method: "LINK_FROM_CAPTION",
        linkFallback: content.links[0],
      });
      return { values: linked.values, source: linked.source, warnings: linked.warnings };
    }
  }

  // Honest fallback: keep the caption verbatim as a draft the user can structure themselves.
  const title = firstLine(content.text).slice(0, 200);
  const warnings = ["no_sections_detected"];
  Object.assign(evidence, { warnings });

  return {
    values: {
      title: title !== "" ? title : "מתכון מייבוא",
      description: "",
      status: "NEEDS_REVIEW",
      language: /[\u0590-\u05ff]/.test(content.text) ? "he" : "en",
      prepTime: "",
      cookTime: "",
      totalTime: "",
      servings: "",
      difficulty: "",
      notes: content.text.slice(0, 4000),
      sourceUrl: content.finalUrl,
      ingredients: [],
      steps: [],
    },
    source: {
      title: title !== "" ? title : "מתכון מייבוא",
      author: content.author,
      sourceType: content.sourceType,
      externalId: content.externalId,
      accessStatus: content.accessStatus,
    },
    warnings,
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

    return {
      values: draft.values,
      source: {
        title: draft.values.title,
        author: draft.author,
        sourceType: "RECIPE_WEBPAGE",
        externalId: null,
        accessStatus: "SUCCESS",
      },
      evidence: {
        finalUrl: page.finalUrl,
        httpStatus: page.status,
        ingredientCount: draft.counts.ingredients,
        stepCount: draft.counts.steps,
        extracted: jsonLd.recipe,
      },
      warnings: draft.warnings,
    };
  } catch {
    return null;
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
