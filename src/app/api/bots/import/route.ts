import { after, NextResponse } from "next/server";
import { z } from "zod";

import { botUserExists } from "@/server/bot-api/service";
import { apiError, botAuthErrorResponse, readJsonBody } from "@/server/bot-api/http";
import { processImportJob } from "@/server/import/pipeline";
import { submitImport } from "@/server/import/service";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  url: z.string().trim().min(1).max(2048),
  userId: z.string().trim().min(1).max(200).optional(),
  user_id: z.string().trim().min(1).max(200).optional(),
});

/**
 * POST /api/bots/import — start an import and return the pre-allocated recipe id immediately.
 *
 * The recipe is created with `id = ImportJob.id`, so the returned id is the real recipe id once
 * the draft is saved. Processing runs in the background (`after`), and the worker recovers the
 * job if this process dies. Webhook subscribers receive `import.completed` / `import.failed`.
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

  const submitted = await submitImport({
    ownerId: userId,
    url: parsed.data.url,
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
