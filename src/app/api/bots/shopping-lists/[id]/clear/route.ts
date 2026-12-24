import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readOptionalJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botShoppingListClearSchema } from "@/server/bot-api/schemas";
import { clearBotShoppingList } from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * POST /api/bots/shopping-lists/:id/clear — empty the list.
 * Body `{ userId, checkedOnly? }`. With `checkedOnly: true` only bought items are removed.
 * The list itself (and its name) stays.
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

  const body = await readOptionalJsonBody(request);
  if (!body.ok) return body.response;

  const owner = await requireBotOwner(readUserId(request, body.value));
  if (!owner.ok) return owner.response;

  const parsed = botShoppingListClearSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "checkedOnly must be a boolean.",
    );
  }

  const cleared = await clearBotShoppingList(
    owner.userId,
    listId,
    parsed.data.checkedOnly ?? false,
  );
  if (cleared === null) {
    return apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.");
  }

  return NextResponse.json({ listId, cleared }, { status: 200, headers: NO_STORE });
}
