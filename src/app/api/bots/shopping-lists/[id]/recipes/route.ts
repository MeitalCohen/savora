import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botRecipeIdSchema } from "@/server/bot-api/schemas";
import { addBotRecipeToShoppingList } from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST /api/bots/shopping-lists/:id/recipes — merge one recipe's ingredients into this list.
 * Body `{ userId, recipeId }`. Re-adding is deduped (`added`/`skipped`), like the website.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const listId = id.trim();
  if (listId === "") return apiError(400, "INVALID_REQUEST", "listId is required.");

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const parsed = botRecipeIdSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid recipe id.",
    );
  }

  const recipeId = parsed.data.recipeId ?? parsed.data.recipe_id;
  if (!recipeId) return apiError(400, "INVALID_REQUEST", "recipeId is required.");

  const result = await addBotRecipeToShoppingList(owner.userId, listId, recipeId);
  if (!result.ok) {
    return result.reason === "list_not_found"
      ? apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.")
      : apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
  }

  return NextResponse.json(
    {
      recipeId: result.recipeId,
      list: result.list,
      added: result.added,
      skipped: result.skipped,
    },
    { status: 200, headers: NO_STORE },
  );
}
