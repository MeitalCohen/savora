import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readJsonBody,
  readOptionalJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botShoppingListItemUpdateSchema } from "@/server/bot-api/schemas";
import {
  removeBotShoppingListItem,
  setBotShoppingListItemChecked,
} from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * PATCH /api/bots/shopping-lists/:id/items/:itemId — mark one item bought or not bought.
 * Body `{ userId, isChecked }`.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id, itemId: rawItemId } = await context.params;
  const listId = id.trim();
  const itemId = rawItemId.trim();
  if (listId === "" || itemId === "") {
    return apiError(400, "INVALID_REQUEST", "listId and itemId are required.");
  }

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const parsed = botShoppingListItemUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "isChecked must be a boolean.",
    );
  }

  const changed = await setBotShoppingListItemChecked(
    owner.userId,
    listId,
    itemId,
    parsed.data.isChecked,
  );
  if (!changed) {
    return apiError(404, "SHOPPING_ITEM_NOT_FOUND", "No item with this id in that list.");
  }

  return NextResponse.json(
    { itemId, isChecked: parsed.data.isChecked },
    { status: 200, headers: NO_STORE },
  );
}

/** DELETE /api/bots/shopping-lists/:id/items/:itemId — remove one item from the list. */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id, itemId: rawItemId } = await context.params;
  const listId = id.trim();
  const itemId = rawItemId.trim();
  if (listId === "" || itemId === "") {
    return apiError(400, "INVALID_REQUEST", "listId and itemId are required.");
  }

  const body = await readOptionalJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const removed = await removeBotShoppingListItem(owner.userId, listId, itemId);
  if (!removed) {
    return apiError(404, "SHOPPING_ITEM_NOT_FOUND", "No item with this id in that list.");
  }

  return NextResponse.json({ itemId, status: "removed" }, { status: 200, headers: NO_STORE });
}
