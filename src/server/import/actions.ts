"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";

import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";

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
