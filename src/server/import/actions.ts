"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";

import type { ImportStage } from "@/generated/prisma/enums";

import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { recoverPendingImportJob } from "@/server/maintenance/service";

import { importPastedRecipe } from "./pasted";
import { processImportJob } from "./pipeline";
import { getImportJob, submitImport } from "./service";

export type ImportFormState = { message: string } | null;
export type PasteFormState = { message: string } | null;

/**
 * `after()` keeps the response fast, but it is best-effort: if the process dies, the job stays
 * in the database. `npm run worker` re-claims such jobs, which is why the pipeline's claim step
 * is a single atomic `updateMany`.
 */
function scheduleProcessing(jobId: string): void {
  after(async () => {
    try {
      await processImportJob(jobId);
    } catch (error) {
      console.error(`[import] job ${jobId} failed outside the pipeline handler`, error);
    }
  });
}

export async function submitImportAction(
  _previousState: ImportFormState,
  formData: FormData,
): Promise<ImportFormState> {
  const user = await requireUser();
  const rawUrl = formData.get("url");

  if (typeof rawUrl !== "string") return { message: he.import.invalidUrl };

  const result = await submitImport({
    ownerId: user.id,
    url: rawUrl,
    inputChannel: "WEBSITE",
  });

  if (!result.ok) return { message: result.message };

  scheduleProcessing(result.jobId);
  revalidatePath("/import");
  redirect(`/import/${result.jobId}`);
}

export type InlineImportResult =
  | { ok: true; jobId: string }
  | { ok: false; message: string };

/**
 * URL import started from the New Recipe page. Instead of redirecting to the standalone import
 * page, the caller stays on the page, polls `getInlineImportStatusAction`, and opens the prefilled
 * hand-writing form once the draft exists.
 */
export async function submitInlineImportAction(rawUrl: string): Promise<InlineImportResult> {
  const user = await requireUser();
  const result = await submitImport({
    ownerId: user.id,
    url: typeof rawUrl === "string" ? rawUrl : "",
    inputChannel: "WEBSITE",
  });

  if (!result.ok) return { ok: false, message: result.message };

  scheduleProcessing(result.jobId);
  revalidatePath("/import");
  return { ok: true, jobId: result.jobId };
}

export type InlineImportStatus =
  | { status: "QUEUED"; stage: ImportStage }
  | { status: "RUNNING"; stage: ImportStage }
  | { status: "COMPLETED"; recipeId: string | null }
  | { status: "FAILED"; errorCode: string | null; errorMessage: string | null }
  | { status: "BLOCKED"; errorCode: string | null; errorMessage: string | null }
  | { status: "MISSING" };

/** Owner-scoped status lookup for an import running inside the New Recipe page. */
export async function getInlineImportStatusAction(jobId: string): Promise<InlineImportStatus> {
  const user = await requireUser();
  if (typeof jobId !== "string" || jobId === "") return { status: "MISSING" };

  const job = await getImportJob(user.id, jobId);
  if (!job) return { status: "MISSING" };

  if (job.status === "QUEUED" || job.status === "RUNNING") {
    // The inline form polls this action every 1.5s. Use the poll to reclaim a job whose original
    // background handler died (the atomic claim prevents duplicate processing).
    after(() => recoverPendingImportJob(job.id));
    return { status: job.status, stage: job.stage };
  }
  if (job.status === "COMPLETED") {
    return { status: "COMPLETED", recipeId: job.recipeId };
  }
  return { status: job.status, errorCode: job.errorCode, errorMessage: job.errorMessage };
}

export type InlinePasteResult =
  | { ok: true; recipeId: string }
  | { ok: false; message: string };

/**
 * Pasted-text import started from the New Recipe page. The recipe is already created as a draft,
 * so the caller only has to open the prefilled hand-writing form for it.
 */
export async function submitInlinePasteAction(input: {
  text: string;
  sourceUrl: string;
}): Promise<InlinePasteResult> {
  const user = await requireUser();
  const result = await importPastedRecipe({
    ownerId: user.id,
    text: typeof input?.text === "string" ? input.text : "",
    sourceUrl: typeof input?.sourceUrl === "string" ? input.sourceUrl : "",
  });

  if (!result.ok) return { ok: false, message: result.message };

  revalidatePath("/");
  return { ok: true, recipeId: result.recipeId };
}

/**
 * Import from pasted text (the fallback for recipes that live in Facebook comments and nested
 * replies, which cannot be fetched without an authorized API).
 */
export async function submitPastedTextAction(
  _previousState: PasteFormState,
  formData: FormData,
): Promise<PasteFormState> {
  const user = await requireUser();

  const text = formData.get("text");
  const sourceUrl = formData.get("sourceUrl");

  if (typeof text !== "string") return { message: he.import.pasteTooShort };

  const result = await importPastedRecipe({
    ownerId: user.id,
    text,
    sourceUrl: typeof sourceUrl === "string" ? sourceUrl : "",
  });

  if (!result.ok) return { message: result.message };

  revalidatePath("/");
  redirect(`/recipes/${result.recipeId}`);
}

export async function retryImportAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const jobId = formData.get("jobId");

  if (typeof jobId !== "string") redirect("/import");

  const previous = await getImportJob(user.id, jobId);
  if (!previous) redirect("/import");

  const result = await submitImport({
    ownerId: user.id,
    url: previous.submittedUrl,
    inputChannel: "WEBSITE",
  });

  if (!result.ok) redirect(`/import/${jobId}`);

  scheduleProcessing(result.jobId);
  revalidatePath("/import");
  redirect(`/import/${result.jobId}`);
}
