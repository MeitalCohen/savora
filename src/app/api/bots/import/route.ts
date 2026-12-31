import { after, NextResponse } from "next/server";
import { z } from "zod";

import { botUserExists, getBotRecipe } from "@/server/bot-api/service";
import { apiError, appBaseUrl, botAuthErrorResponse, readJsonBody } from "@/server/bot-api/http";
import { importPastedRecipe } from "@/server/import/pasted";
import { processImportJob } from "@/server/import/pipeline";
import { submitImport } from "@/server/import/service";
import { recipeImageDataUrlSchema } from "@/server/recipes/schema";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  url: z.string().trim().min(1).max(2048).optional(),
  text: z.string().trim().min(1).max(20_000).optional(),
  sourceUrl: z.string().trim().max(2048).optional(),
  /** Optional dish photo for text imports, as a base64 data URL. */
  image: recipeImageDataUrlSchema.nullable().optional(),
  userId: z.string().trim().min(1).max(200).optional(),
  user_id: z.string().trim().min(1).max(200).optional(),
});

/**
 * POST /api/bots/import — start an import and return the pre-allocated recipe id immediately,
 * or save a recipe from pasted text synchronously.
 *
 * URL imports: the recipe is created with `id = ImportJob.id`, so the returned id is the real
 * recipe id once the draft is saved. Processing runs in the background (`after`), and the worker
 * recovers the job if this process dies. Webhook subscribers receive `import.completed` /
 * `import.failed`.
 *
 * Text imports: exactly one of `url` or `text` is required. `text` goes through the same
 * deterministic pasted-text parser as the website and creates a NEEDS_REVIEW draft immediately, so
 * the response is `201 { recipeId, status: "completed", recipe, links }` with no job or events.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = requestSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid request body.",
    );
  }

  const userId = parsed.data.userId ?? parsed.data.user_id;
  if (!userId) return apiError(400, "INVALID_REQUEST", "userId is required.");
  if (!(await botUserExists(userId))) {
    return apiError(404, "USER_NOT_FOUND", "No user with this id.");
  }

  const url = (parsed.data.url ?? "").trim();
  const text = (parsed.data.text ?? "").trim();
  if (url !== "" && text !== "") {
    return apiError(400, "INVALID_REQUEST", "Send exactly one of url or text, not both.");
  }
  if (url === "" && text === "") {
    return apiError(400, "INVALID_REQUEST", "Send one of url or text.");
  }
  if (url !== "" && parsed.data.image) {
    return apiError(400, "INVALID_REQUEST", "image is only supported with text imports.");
  }

  if (text !== "") {
    const saved = await importPastedRecipe({
      ownerId: userId,
      text,
      sourceUrl: parsed.data.sourceUrl ?? "",
      image: parsed.data.image ?? "",
    });
    if (!saved.ok) return apiError(400, "INVALID_REQUEST", saved.message);

    const found = await getBotRecipe(saved.recipeId, appBaseUrl(request), userId);
    if (!found) {
      return apiError(
        404,
        "RECIPE_NOT_FOUND",
        "The recipe was saved but could not be loaded.",
      );
    }
    return NextResponse.json(
      { recipeId: saved.recipeId, status: "completed", recipe: found.recipe, links: found.links },
      { status: 201, headers: { "cache-control": "no-store" } },
    );
  }

  const submitted = await submitImport({
    ownerId: userId,
    url,
    inputChannel: "BOT",
  });
  if (!submitted.ok) return apiError(400, submitted.code, submitted.message);

  const recipeId = submitted.jobId;
  after(async () => {
    try {
      await processImportJob(recipeId);
    } catch (error) {
      console.error(`[bot-api] import job ${recipeId} failed outside the pipeline handler`, error);
    }
  });

  return NextResponse.json(
    { recipeId, status: "queued" },
    { status: 202, headers: { "cache-control": "no-store" } },
  );
}
