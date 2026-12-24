import { randomInt } from "node:crypto";

import { prisma } from "@/server/db";
import { logActivity } from "@/server/activity/service";

/**
 * Bot channel linking.
 *
 * A website user generates a short-lived, single-use code while signed in. The bot redeems it
 * with `/start <code>` (deep link) or `/link <code>`, which binds that channel chat to the owner.
 * The models are channel-agnostic (`telegram`, `whatsapp`, ...); only the website UI is
 * Telegram-specific for now.
 */

export const BOT_LINK_CODE_TTL_MS = 10 * 60 * 1000;
export const TELEGRAM_CHANNEL = "telegram";

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH = 8;
const CODE_PATTERN = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const MAX_CREATE_ATTEMPTS = 5;

export type LinkedBotChatDto = {
  id: string;
  channel: string;
  externalChatId: string;
  ownerId: string;
  displayName: string | null;
  username: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateLinkCodeResult = { code: string; expiresAt: Date };

export type RedeemLinkCodeResult =
  | { ok: true; chat: LinkedBotChatDto; ownerId: string }
  | { ok: false; reason: "invalid" | "expired" | "used" };

export type LinkCodeDto = { code: string; expiresAt: Date };

export type BotChatRow = {
  id: string;
  channel: string;
  externalChatId: string;
  ownerId: string;
  displayName: string | null;
  username: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toLinkedBotChatDto(chat: BotChatRow): LinkedBotChatDto {
  return {
    id: chat.id,
    channel: chat.channel,
    externalChatId: chat.externalChatId,
    ownerId: chat.ownerId,
    displayName: chat.displayName,
    username: chat.username,
    createdAt: chat.createdAt.toISOString(),
    updatedAt: chat.updatedAt.toISOString(),
  };
}

/**
 * Creates a fresh link code and invalidates every earlier code for the same owner + channel, so
 * only the most recently shown code can be redeemed.
 */
export async function createLinkCode(
  ownerId: string,
  channel: string,
  options: { now?: Date } = {},
): Promise<CreateLinkCodeResult> {
  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + BOT_LINK_CODE_TTL_MS);

  await prisma.botLinkCode.deleteMany({ where: { ownerId, channel } });

  for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt += 1) {
    const code = generateCode();
    try {
      await prisma.botLinkCode.create({
        data: { code, channel, ownerId, expiresAt },
      });
      return { code, expiresAt };
    } catch (error) {
      // A collision on the unique code is astronomically unlikely; retry a few times anyway.
      if (isUniqueConstraintError(error)) continue;
      throw error;
    }
  }

  throw new Error("Could not create a unique bot link code");
}

/**
 * Redeems a code atomically: the conditional `updateMany` makes a single-use code safe even if
 * two updates arrive at the same time. Rebinding an already-linked chat simply moves it to the
 * owner that redeemed the new code.
 */
export async function redeemLinkCode(input: {
  channel: string;
  code: string;
  externalChatId: string;
  displayName?: string | null;
  username?: string | null;
  now?: Date;
}): Promise<RedeemLinkCodeResult> {
  const now = input.now ?? new Date();
  const code = normalizeCode(input.code);
  if (code === "" || !CODE_PATTERN.test(code)) return { ok: false, reason: "invalid" };

  const result = await prisma.$transaction(
    async (tx): Promise<RedeemLinkCodeResult> => {
    const row = await tx.botLinkCode.findUnique({ where: { code } });
    if (!row || row.channel !== input.channel) {
      return { ok: false, reason: "invalid" };
    }
    if (row.usedAt) return { ok: false, reason: "used" };
    if (row.expiresAt.getTime() <= now.getTime()) {
      return { ok: false, reason: "expired" };
    }

    // A disabled owner cannot bind a new chat; leave the code unconsumed so it can be used after
    // the account is re-enabled (while it is still within its short TTL).
    const owner = await tx.user.findUnique({
      where: { id: row.ownerId },
      select: { disabledAt: true },
    });
    if (!owner || owner.disabledAt !== null) {
      return { ok: false, reason: "invalid" };
    }

    const claimed = await tx.botLinkCode.updateMany({
      where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count === 0) return { ok: false, reason: "used" };

    const chat = await tx.botChat.upsert({
      where: {
        channel_externalChatId: {
          channel: input.channel,
          externalChatId: input.externalChatId,
        },
      },
      update: {
        ownerId: row.ownerId,
        displayName: input.displayName ?? null,
        username: input.username ?? null,
      },
      create: {
        channel: input.channel,
        externalChatId: input.externalChatId,
        ownerId: row.ownerId,
        displayName: input.displayName ?? null,
        username: input.username ?? null,
      },
    });

    await tx.botLinkCode.update({
      where: { id: row.id },
      data: { usedByChatId: chat.id },
    });

    return { ok: true, ownerId: row.ownerId, chat: toLinkedBotChatDto(chat) };
    },
  );

  if (result.ok) {
    await logActivity({
      userId: result.ownerId,
      action: "TELEGRAM_LINKED",
      targetType: "botChat",
      targetId: result.chat.id,
      targetLabel: result.chat.displayName ?? result.chat.username ?? result.chat.externalChatId,
      metadata: { channel: input.channel },
    });
  }

  return result;
}

/** Returns a still-valid code only when it belongs to this owner and channel. */
export async function getActiveLinkCode(input: {
  ownerId: string;
  channel: string;
  code: string;
  now?: Date;
}): Promise<LinkCodeDto | null> {
  const code = normalizeCode(input.code);
  if (code === "" || !CODE_PATTERN.test(code)) return null;

  const now = input.now ?? new Date();
  const row = await prisma.botLinkCode.findFirst({
    where: {
      code,
      ownerId: input.ownerId,
      channel: input.channel,
      usedAt: null,
      expiresAt: { gt: now },
    },
    select: { code: true, expiresAt: true },
  });
  return row;
}

/**
 * Resolves a channel chat to its still-active owner. A chat whose owner was disabled is treated
 * as unlinked (the bot refuses commands and the API reports CHAT_NOT_FOUND), so disabling an
 * account revokes its bot access as well as its website session and new imports.
 */
export async function findBotChatByExternalId(input: {
  channel: string;
  externalChatId: string;
}): Promise<LinkedBotChatDto | null> {
  const chat = await prisma.botChat.findFirst({
    where: {
      channel: input.channel,
      externalChatId: input.externalChatId,
      owner: { disabledAt: null },
    },
  });
  return chat ? toLinkedBotChatDto(chat) : null;
}

export async function listLinkedChats(
  ownerId: string,
  channel: string,
): Promise<LinkedBotChatDto[]> {
  const chats = await prisma.botChat.findMany({
    where: { ownerId, channel },
    orderBy: { createdAt: "desc" },
  });
  return chats.map(toLinkedBotChatDto);
}

export async function findLinkedChatById(
  ownerId: string,
  chatId: string,
): Promise<LinkedBotChatDto | null> {
  const chat = await prisma.botChat.findFirst({ where: { id: chatId, ownerId } });
  return chat ? toLinkedBotChatDto(chat) : null;
}

export async function disconnectBotChat(ownerId: string, chatId: string): Promise<boolean> {
  const result = await prisma.botChat.deleteMany({ where: { id: chatId, ownerId } });
  return result.count > 0;
}

/** Unlinks a channel chat by its channel-native id (used by the bot HTTP API). */
export async function disconnectBotChatByExternalId(input: {
  channel: string;
  externalChatId: string;
}): Promise<boolean> {
  const result = await prisma.botChat.deleteMany({
    where: { channel: input.channel, externalChatId: input.externalChatId },
  });
  return result.count > 0;
}

export function normalizeCode(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, "");
}

/** True when a typed/pasted code matches the exact generated shape (8 chars, safe alphabet). */
export function isPlausibleLinkCode(raw: string): boolean {
  return CODE_PATTERN.test(normalizeCode(raw));
}

function generateCode(): string {
  let code = "";
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
