import { NextResponse } from "next/server";

import {
  apiError,
  botAuthErrorResponse,
  readJsonBody,
  readUserId,
  requireBotOwner,
} from "@/server/bot-api/http";
import { botShoppingListNameSchema } from "@/server/bot-api/schemas";
import {
  createBotShoppingList,
  listBotShoppingLists,
} from "@/server/bot-api/service";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** GET /api/bots/shopping-lists?userId= — every named shopping list with item counts. */
export async function GET(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const owner = await requireBotOwner(readUserId(request));
  if (!owner.ok) return owner.response;

  const lists = await listBotShoppingLists(owner.userId);
  return NextResponse.json({ lists }, { status: 200, headers: NO_STORE });
}

/** POST /api/bots/shopping-lists — create a named list (body `{ userId, name }`). */
export async function POST(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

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

  const result = await createBotShoppingList(owner.userId, parsed.data.name);
  if (!result.ok) {
    return apiError(404, "SHOPPING_LIST_NOT_FOUND", "No shopping list with this id for this user.");
  }

  return NextResponse.json({ list: result.list }, { status: 201, headers: NO_STORE });
}
