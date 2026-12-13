import type { ImportStage } from "@/generated/prisma/enums";

import { prisma } from "@/server/db";
import { createRecipe } from "@/server/recipes/service";

import { buildDraftValues } from "./draft";
import { isBlockedFailure, ImportFailure, toImportFailure } from "./errors";
import { fetchHtml, type FetchLike } from "./fetcher";
import { extractRecipeJsonLd } from "./jsonld";
import { extractHtmlLang, extractReadableText } from "./readable";
import { validateImportUrl } from "./url-guard";

/**
 * Import pipeline orchestration — framework-free on purpose.
 *
 * Both entry points call this: the website (via `after()` in a Server Action) and the worker
 * loop (`npm run worker`) that recovers jobs a crash left behind. The `updateMany` claim below
 * is what makes that safe: only one caller can transition a job into RUNNING, so the two paths
 * can never process the same job twice.
 *
 * Stages mirror the brief: validate URL -> fetch source -> extract -> save draft.
 * Link discovery / merging / AI arrive with the Facebook adapter and the AI provider.
 */

export type ImportDeps = {
  fetchImpl?: FetchLike;
  now?: () => Date;
};

export type ProcessOptions = {
  /** Accept a RUNNING job whose last update is older than this (worker crash recovery). */
  allowStaleMs?: number;
};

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
    const validated = validateImportUrl(job.submittedUrl);
    if (!validated.ok) throw new ImportFailure(validated.code, "VALIDATE_URL");

    await advance("FETCH_SOURCE");
    const page = await fetchHtml(job.submittedUrl, { fetchImpl: deps.fetchImpl });
    Object.assign(evidence, {
      finalUrl: page.finalUrl,
      httpStatus: page.status,
      contentType: page.contentType,
      bytes: page.bytes,
      redirects: page.redirects,
    });

    await advance("EXTRACT");
    const readable = extractReadableText(page.html);
    const jsonLd = extractRecipeJsonLd(page.html);
    Object.assign(evidence, {
      method: "JSONLD",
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
    });

    await advance("SAVE_DRAFT");
    const recipeId = await createRecipe(job.ownerId, draft.values);

    await prisma.recipe.update({
      where: { id: recipeId },
      data: {
        extractionJson: JSON.stringify({
          method: "JSONLD",
          sourceUrl: page.finalUrl,
          warnings: draft.warnings,
          extracted: jsonLd.recipe,
        }),
      },
    });

    // Provenance on the source row: which page, what it was called, who wrote it.
    await prisma.recipeSource.updateMany({
      where: { recipeId },
      data: { sourceTitle: draft.values.title, sourceAuthor: draft.author },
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
