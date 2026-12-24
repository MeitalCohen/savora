import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readJsonBody,
  readOptionalJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botShoppingListNameSchema } from "@/server/bot-api/schemas";
import {
  deleteBotShoppingList,
  getBotShoppingList,
  renameBotShoppingList,
} from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** GET /api/bots/shopping-lists/:id?userId= — one list with its grouped items. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const listId = id.trim();
  if (listId === "") return apiError(400, "INVALID_REQUEST", "listId is required.");

  const owner = await requireBotOwner(readUserId(request));
  if (!owner.ok) return owner.response;

  const list = await getBotShoppingList(owner.userId, listId);
  if (!list) {
    return apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.");
  }

  return NextResponse.json({ list }, { status: 200, headers: NO_STORE });
}

/** PATCH /api/bots/shopping-lists/:id — rename (body `{ userId, name }`). */
export async function PATCH(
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

  const parsed = botShoppingListNameSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid shopping list name.",
    );
  }

  const result = await renameBotShoppingList(owner.userId, listId, parsed.data.name);
  if (!result.ok) {
    return apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.");
  }

  return NextResponse.json({ list: result.list }, { status: 200, headers: NO_STORE });
}

/** DELETE /api/bots/shopping-lists/:id — delete the list and its items (recipes are untouched). */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const { id } = await context.params;
  const listId = id.trim();
  if (listId === "") return apiError(400, "INVALID_REQUEST", "listId is required.");

  const body = await readOptionalJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const deleted = await deleteBotShoppingList(owner.userId, listId);
  if (!deleted) {
    return apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.");
  }

  return NextResponse.json({ listId, status: "deleted" }, { status: 200, headers: NO_STORE });
}
