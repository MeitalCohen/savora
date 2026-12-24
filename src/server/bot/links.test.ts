import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  createLinkCode,
  disconnectBotChat,
  findBotChatByExternalId,
  getActiveLinkCode,
  listLinkedChats,
  redeemLinkCode,
  TELEGRAM_CHANNEL,
} from "./links";

async function resetDatabase(): Promise<void> {
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("bot link codes", () => {
  it("redeems a code once and links the chat to the owner", async () => {
    const ownerId = await createUser("meital");
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);

    const active = await getActiveLinkCode({
      ownerId,
      channel: TELEGRAM_CHANNEL,
      code,
    });
    expect(active?.code).toBe(code);

    const result = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code: code.toUpperCase(),
      externalChatId: "777",
      displayName: "Meital",
      username: "meital",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected redeem to succeed");
    expect(result.ownerId).toBe(ownerId);
    expect(result.chat).toMatchObject({
      channel: TELEGRAM_CHANNEL,
      externalChatId: "777",
      ownerId,
      displayName: "Meital",
      username: "meital",
    });

    const second = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code,
      externalChatId: "888",
    });
    expect(second).toEqual({ ok: false, reason: "used" });
  });

  it("rejects an expired code", async () => {
    const ownerId = await createUser("meital");
    const createdAt = new Date("2026-12-16T10:00:00.000Z");
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL, { now: createdAt });

    const result = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code,
      externalChatId: "777",
      now: new Date(createdAt.getTime() + 11 * 60 * 1000),
    });

    expect(result).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects an unknown code and a code for another channel", async () => {
    const ownerId = await createUser("meital");
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);

    expect(
      await redeemLinkCode({
        channel: TELEGRAM_CHANNEL,
        code: "does-not-exist",
        externalChatId: "777",
      }),
    ).toEqual({ ok: false, reason: "invalid" });

    expect(
      await redeemLinkCode({
        channel: "whatsapp",
        code,
        externalChatId: "777",
      }),
    ).toEqual({ ok: false, reason: "invalid" });
  });

  it("invalidates the previous code when a new one is generated", async () => {
    const ownerId = await createUser("meital");
    const first = await createLinkCode(ownerId, TELEGRAM_CHANNEL);
    const second = await createLinkCode(ownerId, TELEGRAM_CHANNEL);

    expect(second.code).not.toBe(first.code);
    expect(
      await getActiveLinkCode({ ownerId, channel: TELEGRAM_CHANNEL, code: first.code }),
    ).toBeNull();
    expect(
      await redeemLinkCode({
        channel: TELEGRAM_CHANNEL,
        code: first.code,
        externalChatId: "777",
      }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(
      await getActiveLinkCode({ ownerId, channel: TELEGRAM_CHANNEL, code: second.code }),
    ).not.toBeNull();
  });

  it("maps separate chats, including group chats, to separate owners", async () => {
    const ownerA = await createUser("alice");
    const ownerB = await createUser("bob");
    const codeA = await createLinkCode(ownerA, TELEGRAM_CHANNEL);
    const codeB = await createLinkCode(ownerB, TELEGRAM_CHANNEL);

    const group = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code: codeA.code,
      externalChatId: "-100111",
      displayName: "Family group",
    });
    const otherGroup = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code: codeB.code,
      externalChatId: "-100222",
      displayName: "Friends group",
    });
    if (!group.ok || !otherGroup.ok) throw new Error("expected redeems to succeed");

    expect(group.chat.ownerId).toBe(ownerA);
    expect(group.chat.displayName).toBe("Family group");
    expect(otherGroup.chat.ownerId).toBe(ownerB);
    expect(await listLinkedChats(ownerA, TELEGRAM_CHANNEL)).toHaveLength(1);
    expect(await listLinkedChats(ownerB, TELEGRAM_CHANNEL)).toHaveLength(1);
  });

  it("treats a chat whose owner was disabled as unlinked", async () => {
    const ownerId = await createUser("meital");
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);
    const redeemed = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code,
      externalChatId: "777",
    });
    if (!redeemed.ok) throw new Error("expected redeem to succeed");

    expect(
      await findBotChatByExternalId({ channel: TELEGRAM_CHANNEL, externalChatId: "777" }),
    ).not.toBeNull();

    await prisma.user.update({ where: { id: ownerId }, data: { disabledAt: new Date() } });

    expect(
      await findBotChatByExternalId({ channel: TELEGRAM_CHANNEL, externalChatId: "777" }),
    ).toBeNull();
  });

  it("does not expose another owner's code or chat", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone");
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);

    expect(
      await getActiveLinkCode({ ownerId: otherId, channel: TELEGRAM_CHANNEL, code }),
    ).toBeNull();

    const redeemed = await redeemLinkCode({
      channel: TELEGRAM_CHANNEL,
      code,
      externalChatId: "777",
    });
    if (!redeemed.ok) throw new Error("expected redeem to succeed");

    expect(await listLinkedChats(otherId, TELEGRAM_CHANNEL)).toEqual([]);
    expect(await disconnectBotChat(otherId, redeemed.chat.id)).toBe(false);
    expect(await disconnectBotChat(ownerId, redeemed.chat.id)).toBe(true);
    expect(await listLinkedChats(ownerId, TELEGRAM_CHANNEL)).toEqual([]);
  });
});
