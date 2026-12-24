import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botShoppingListItemSchema } from "@/server/bot-api/schemas";
import { addBotShoppingListItem } from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST /api/bots/shopping-lists/:id/items — add a manual item.
 * Body `{ userId, name, quantity?, unit?, recipeId? }`. `recipeId` optionally attributes the
 * item to one of the owner's recipes; omit it for a general item.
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

  const parsed = botShoppingListItemSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid shopping list item.",
    );
  }

  const result = await addBotShoppingListItem(owner.userId, listId, parsed.data);
  if (!result.ok) {
    return result.reason === "list_not_found"
      ? apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.")
      : apiError(404, "RECIPE_NOT_FOUND", "No recipe with this id for this user.");
  }

  return NextResponse.json(
    { itemId: result.itemId, listId },
    { status: 201, headers: NO_STORE },
  );
}
