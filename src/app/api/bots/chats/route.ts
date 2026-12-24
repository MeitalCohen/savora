import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, botAuthErrorResponse, readJsonBody, readOptionalJsonBody } from "@/server/bot-api/http";
import {
  disconnectBotChatByExternalId,
  findBotChatByExternalId,
  redeemLinkCode,
  type LinkedBotChatDto,
} from "@/server/bot/links";

export const dynamic = "force-dynamic";

const DEFAULT_CHANNEL = "telegram";

const lookupSchema = z.object({
  channel: z.string().trim().min(1).max(50).default(DEFAULT_CHANNEL),
  externalChatId: z.string().trim().min(1).max(200).optional(),
  external_chat_id: z.string().trim().min(1).max(200).optional(),
});

const linkSchema = z.object({
  code: z.string().trim().min(1).max(64),
  channel: z.string().trim().min(1).max(50).default(DEFAULT_CHANNEL),
  externalChatId: z.string().trim().min(1).max(200).optional(),
  external_chat_id: z.string().trim().min(1).max(200).optional(),
  displayName: z.string().trim().max(255).optional(),
  display_name: z.string().trim().max(255).optional(),
  username: z.string().trim().max(255).optional(),
});

const unlinkSchema = z.object({
  channel: z.string().trim().min(1).max(50).default(DEFAULT_CHANNEL),
  externalChatId: z.string().trim().min(1).max(200).optional(),
  external_chat_id: z.string().trim().min(1).max(200).optional(),
});

function chatResponse(chat: LinkedBotChatDto): NextResponse {
  return NextResponse.json(
    { chat, ownerId: chat.ownerId },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}

/**
 * GET /api/bots/chats?channel=telegram&externalChatId=... — resolve a channel chat to its owner.
 *
 * Prepared for an API-only Savi (bot process); the current Savi still reads BotChat directly
 * from the shared database. Requires the same BOT_API_TOKEN as the other bot endpoints.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const query = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = lookupSchema.safeParse(query);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid chat lookup.",
    );
  }

  const externalChatId = parsed.data.externalChatId ?? parsed.data.external_chat_id;
  if (!externalChatId) {
    return apiError(400, "INVALID_REQUEST", "externalChatId is required.");
  }

  const chat = await findBotChatByExternalId({
    channel: parsed.data.channel,
    externalChatId,
  });
  if (!chat) return apiError(404, "CHAT_NOT_FOUND", "This chat is not linked.");

  return chatResponse(chat);
}

/**
 * POST /api/bots/chats — redeem a website link code and bind a channel chat to its owner.
 *
 * The future API mode of Savi uses this instead of calling `redeemLinkCode` through the shared
 * database. The current Savi does not call it. The code is still created by the signed-in website
 * user on /settings/telegram, so the owner is always chosen by the account, never by the caller.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = linkSchema.safeParse(body.value);
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid link request.",
    );
  }

  const externalChatId = parsed.data.externalChatId ?? parsed.data.external_chat_id;
  if (!externalChatId) {
    return apiError(400, "INVALID_REQUEST", "externalChatId is required.");
  }

  const result = await redeemLinkCode({
    channel: parsed.data.channel,
    code: parsed.data.code,
    externalChatId,
    displayName: parsed.data.displayName ?? parsed.data.display_name ?? null,
    username: parsed.data.username ?? null,
  });

  if (!result.ok) {
    const code =
      result.reason === "expired"
        ? "LINK_CODE_EXPIRED"
        : result.reason === "used"
          ? "LINK_CODE_USED"
          : "LINK_CODE_INVALID";
    return apiError(400, code, "This link code cannot be redeemed.");
  }

  return chatResponse(result.chat);
}

/**
 * DELETE /api/bots/chats?channel=telegram&externalChatId=... — unlink a channel chat.
 *
 * The same values may be sent as a JSON body. Returns 404 when the chat was not linked.
 */
export async function DELETE(request: Request): Promise<NextResponse> {
  const authError = botAuthErrorResponse(request);
  if (authError) return authError;

  const query = Object.fromEntries(new URL(request.url).searchParams);
  const body = await readOptionalJsonBody(request);
  if (!body.ok) return body.response;

  const bodyRecord =
    typeof body.value === "object" && body.value !== null
      ? (body.value as Record<string, unknown>)
      : {};
  const parsed = unlinkSchema.safeParse({ ...query, ...bodyRecord });
  if (!parsed.success) {
    return apiError(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid chat lookup.",
    );
  }

  const externalChatId = parsed.data.externalChatId ?? parsed.data.external_chat_id;
  if (!externalChatId) {
    return apiError(400, "INVALID_REQUEST", "externalChatId is required.");
  }

  const unlinked = await disconnectBotChatByExternalId({
    channel: parsed.data.channel,
    externalChatId,
  });
  if (!unlinked) return apiError(404, "CHAT_NOT_FOUND", "This chat is not linked.");

  return NextResponse.json(
    { channel: parsed.data.channel, externalChatId, status: "unlinked" },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}
