import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readOptionalJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { approveBotRecipe } from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST /api/bots/recipes/:id/approve — confirm a draft/needs-review recipe as ready.
 * `userId` comes from the query or the (optional) JSON body. Idempotent when already ready.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const recipeId = id.trim();
  if (recipeId === "") return apiError(400, "INVALID_REQUEST", "recipeId is required.");

  const body = await readOptionalJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const result = await approveBotRecipe(owner.userId, recipeId);
  if (!result.ok) {
    return apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
  }

  return NextResponse.json({ recipeId, status: "ready" }, { status: 200, headers: NO_STORE });
}
