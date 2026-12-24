import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, botAuthErrorResponse, readJsonBody } from "@/server/bot-api/http";
import {
  addRecipeToCurrentShoppingListForBot,
  botUserActive,
  botUserExists,
} from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  recipeId: z.string().trim().min(1).max(200).optional(),
  recipe_id: z.string().trim().min(1).max(200).optional(),
  userId: z.string().trim().min(1).max(200).optional(),
  user_id: z.string().trim().min(1).max(200).optional(),
});

/**
 * POST /api/bots/shopping-list — merge a recipe's ingredients into the user's current list.
 *
 * "Current" means the most recently changed list; one is created on demand. The same per-list
 * dedupe as the website applies, so re-adding a recipe reports skipped rows instead of doubling.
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

  const recipeId = parsed.data.recipeId ?? parsed.data.recipe_id;
  const userId = parsed.data.userId ?? parsed.data.user_id;
  if (!recipeId || !userId) {
    return apiError(400, "INVALID_REQUEST", "recipeId and userId are required.");
  }

  if (!(await botUserExists(userId))) {
    return apiError(404, "USER_NOT_FOUND", "No user with this id.");
  }
  if (!(await botUserActive(userId))) {
    return apiError(403, "ACCOUNT_DISABLED", "This account is disabled.");
  }

  const result = await addRecipeToCurrentShoppingListForBot(userId, recipeId);
  if (!result) {
    return apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
  }

  return NextResponse.json(result, {
    status: 200,
    headers: { "cache-control": "no-store" },
  });
}
