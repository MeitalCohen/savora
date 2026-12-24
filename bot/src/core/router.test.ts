import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { createLinkCode, TELEGRAM_CHANNEL } from "@/server/bot/links";

import type { BotConfig } from "../config";
import { getBotMessages } from "../i18n";

import { CallbackRegistry } from "./callbacks";
import { handleIncomingEvent } from "./router";
import type { BotChannel, IncomingCallbackEvent, IncomingMessageEvent } from "./types";

const config: BotConfig = {
  transport: "polling",
  token: "test-token",
  webhookUrl: "https://recipes.example.com/webhook",
  webhookSecret: "test-secret-0123456789",
  webhookPath: "/webhook",
  host: "127.0.0.1",
  port: 8081,
  locale: "he",
  appBaseUrl: "http://localhost:3000",
  reconcileIntervalMs: 3_000,
  maxNotifyAttempts: 5,
};

function fakeChannel() {
  const sent: Array<{ chatId: string; text: string }> = [];
  const answers: Array<{ callbackId: string; text: string | undefined }> = [];
  const channel: BotChannel = {
    name: "telegram",
    async sendMessage(chatId, message) {
      sent.push({ chatId, text: message.text });
    },
    async answerCallback(callbackId, text) {
      answers.push({ callbackId, text });
    },
  };
  return { channel, sent, answers };
}

function messageEvent(
  overrides: Partial<IncomingMessageEvent> = {},
): IncomingMessageEvent {
  return {
    type: "message",
    channel: "telegram",
    updateId: "1",
    chatId: "777",
    chatType: "private",
    userId: "777",
    text: "hello",
    displayName: "Meital",
    username: "meital",
    chatTitle: null,
    messageId: "10",
    ...overrides,
  };
}

async function resetDatabase(): Promise<void> {
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

async function createOwner(): Promise<string> {
  const user = await prisma.user.create({
    data: { username: "meital", email: "meital@example.com", displayName: "Meital", passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

function createRouter(channel: BotChannel, overrides: Partial<BotConfig> = {}) {
  return {
    channel,
    config: { ...config, ...overrides },
    messages: getBotMessages("he"),
    callbacks: new CallbackRegistry(),
    log: () => {},
  };
}

beforeEach(async () => {
  await resetDatabase();
});

describe("handleIncomingEvent", () => {
  it("tells an unlinked chat where to connect before importing anything", async () => {
    const { channel, sent } = fakeChannel();
    await handleIncomingEvent(messageEvent({ text: "https://example.com/recipe" }), createRouter(channel));

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`${config.appBaseUrl}/settings/telegram`);
    expect(await prisma.importJob.count()).toBe(0);
  });

  it("links a chat with /link <code> and then accepts commands", async () => {
    const ownerId = await createOwner();
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: `/link ${code}` }), router);

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").linkSuccess);
    const chat = await prisma.botChat.findUniqueOrThrow({
      where: { channel_externalChatId: { channel: "telegram", externalChatId: "777" } },
    });
    expect(chat.ownerId).toBe(ownerId);

    await handleIncomingEvent(messageEvent({ text: "/help" }), router);
    expect(sent[1].text).toBe(getBotMessages("he").help);
  });

  it("stops acting for a linked chat once its owner is disabled", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const recipe = await prisma.recipe.create({
      data: { ownerId, title: "עוגה" },
      select: { id: true, title: true },
    });
    await prisma.user.update({ where: { id: ownerId }, data: { disabledAt: new Date() } });

    const { channel, sent } = fakeChannel();
    await handleIncomingEvent(
      messageEvent({ text: `/remove ${recipe.title}` }),
      createRouter(channel),
    );

    // The chat is now just another unlinked chat: no recipe was removed.
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`${config.appBaseUrl}/settings/telegram`);
    const stored = await prisma.recipe.findUniqueOrThrow({
      where: { id: recipe.id },
      select: { deletedAt: true },
    });
    expect(stored.deletedAt).toBeNull();
  });

  it("asks for one link when several are sent", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "https://a.example.com/1 https://b.example.com/2" }),
      createRouter(channel),
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").multipleUrls);
    expect(await prisma.importJob.count()).toBe(0);
  });

  it("replies with the localized validation error when the URL is rejected", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(messageEvent({ text: "http://localhost/recipe" }), createRouter(channel));

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").importErrors.BLOCKED_URL);
    expect(await prisma.importJob.count()).toBe(0);
  });

  it("links a group chat to an owner using the group title", async () => {
    const ownerId = await createOwner();
    const { code } = await createLinkCode(ownerId, TELEGRAM_CHANNEL);
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({
        chatId: "-100123",
        chatType: "group",
        chatTitle: "המשפחה",
        text: `/link ${code}`,
      }),
      createRouter(channel),
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").linkSuccess);
    const chat = await prisma.botChat.findUniqueOrThrow({
      where: {
        channel_externalChatId: { channel: "telegram", externalChatId: "-100123" },
      },
    });
    expect(chat.ownerId).toBe(ownerId);
    expect(chat.displayName).toBe("המשפחה");
    expect(chat.username).toBeNull();
  });

  it("does not reply to ordinary group chatter, but does process group links", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: {
        channel: "telegram",
        externalChatId: "-100123",
        ownerId,
        displayName: "המשפחה",
      },
    });
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(
      messageEvent({
        chatId: "-100123",
        chatType: "group",
        chatTitle: "המשפחה",
        text: "מה אוכלים היום?",
      }),
      router,
    );
    expect(sent).toEqual([]);

    await handleIncomingEvent(
      messageEvent({
        chatId: "-100123",
        chatType: "group",
        chatTitle: "המשפחה",
        text: "http://localhost/recipe",
      }),
      router,
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").importErrors.BLOCKED_URL);
    expect(sent[0].chatId).toBe("-100123");
  });

  it("ignores channel posts and group chatter from an unlinked chat", async () => {
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(
      messageEvent({ chatType: "channel", text: "https://a.example.com/1" }),
      router,
    );
    await handleIncomingEvent(
      messageEvent({ chatId: "-100123", chatType: "group", text: "just chatting" }),
      router,
    );
    expect(sent).toEqual([]);

    await handleIncomingEvent(
      messageEvent({
        chatId: "-100123",
        chatType: "group",
        text: "https://a.example.com/1",
      }),
      router,
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`${config.appBaseUrl}/settings/telegram`);
  });

  it("ignores commands addressed to another bot and fails closed without a configured username", async () => {
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/help@otherbot" }),
      createRouter(channel, { botUsername: "savibot" }),
    );
    await handleIncomingEvent(
      messageEvent({ text: "/help@savibot" }),
      createRouter(channel, { botUsername: "savibot" }),
    );
    await handleIncomingEvent(
      messageEvent({ text: "/help@savibot" }),
      createRouter(channel, { botUsername: undefined }),
    );

    // Only the command addressed to this bot (second call) ran.
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`${config.appBaseUrl}/settings/telegram`);
  });

  it("does not dispatch commands with over-long arguments", async () => {
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel, { botUsername: "savibot" });

    await handleIncomingEvent(
      messageEvent({ text: `/recipe ${"a".repeat(257)}` }),
      router,
    );

    expect(await prisma.importJob.count()).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").commandTooLong);
  });

  it("ignores oversized messages and invalid callback data", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const { channel, sent, answers } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "a".repeat(4097) }), router);
    expect(sent).toEqual([]);

    const callback: IncomingCallbackEvent = {
      type: "callback",
      channel: "telegram",
      updateId: "2",
      chatId: "777",
      chatType: "private",
      userId: "777",
      callbackId: "cb-1",
      data: "recipe:view:\u0000",
      displayName: "Meital",
      username: "meital",
      messageId: "10",
    };
    await handleIncomingEvent(callback, router);

    expect(sent).toEqual([]);
    expect(answers).toEqual([
      { callbackId: "cb-1", text: getBotMessages("he").unknownAction },
    ]);
  });

  it("answers unknown commands with a specific hint instead of silently showing help", async () => {
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(messageEvent({ text: "/bake cake" }), createRouter(channel));

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").unknownCommand("bake"));
  });

  it("explains that non-text messages are not supported in private chats", async () => {
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      {
        type: "unsupported",
        channel: "telegram",
        updateId: "1",
        chatId: "777",
        chatType: "private",
        userId: "777",
        displayName: "Meital",
        username: "meital",
        chatTitle: null,
        messageId: "10",
      },
      createRouter(channel),
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(getBotMessages("he").unsupportedMessage);
  });

  it("guides an unlinked chat to connect when an old button is pressed", async () => {
    const { channel, sent, answers } = fakeChannel();
    const event: IncomingCallbackEvent = {
      type: "callback",
      channel: "telegram",
      updateId: "2",
      chatId: "777",
      chatType: "private",
      userId: "777",
      callbackId: "cb-1",
      data: "menu:help",
      displayName: "Meital",
      username: "meital",
      messageId: "10",
    };

    await handleIncomingEvent(event, createRouter(channel));

    expect(answers).toEqual([
      { callbackId: "cb-1", text: getBotMessages("he").chatNotLinked },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(`${config.appBaseUrl}/settings/telegram`);
  });

  it("turns a failed button handler into a callback error and a durable message", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const { channel, sent, answers } = fakeChannel();
    const callbacks = new CallbackRegistry().register("menu", async () => {
      throw new Error("database unavailable");
    });
    const event: IncomingCallbackEvent = {
      type: "callback",
      channel: "telegram",
      updateId: "2",
      chatId: "777",
      chatType: "private",
      userId: "777",
      callbackId: "cb-1",
      data: "menu:help",
      displayName: "Meital",
      username: "meital",
      messageId: "10",
    };

    await handleIncomingEvent(event, {
      channel,
      config,
      messages: getBotMessages("he"),
      callbacks,
      log: () => {},
    });

    expect(answers).toEqual([
      { callbackId: "cb-1", text: getBotMessages("he").callbackError },
    ]);
    expect(sent.map((entry) => entry.text)).toEqual([
      getBotMessages("he").callbackError,
    ]);
  });

  it("sends a context-specific error when command or import handling fails", async () => {
    function flakyChannel() {
      const sent: Array<{ chatId: string; text: string }> = [];
      let failedOnce = false;
      const channel: BotChannel = {
        name: "telegram",
        async sendMessage(chatId, message) {
          if (!failedOnce) {
            failedOnce = true;
            throw new Error("temporary failure");
          }
          sent.push({ chatId, text: message.text });
        },
        async answerCallback() {},
      };
      return { channel, sent };
    }

    const link = flakyChannel();
    await handleIncomingEvent(
      messageEvent({ text: "/link nope" }),
      createRouter(link.channel),
    );
    expect(link.sent[0]?.text).toBe(
      getBotMessages("he").linkingError(`${config.appBaseUrl}/settings/telegram`),
    );

    const recipe = flakyChannel();
    await handleIncomingEvent(
      messageEvent({ text: "/recipe cake" }),
      createRouter(recipe.channel),
    );
    expect(recipe.sent[0]?.text).toBe(getBotMessages("he").recipeActionError);

    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const importing = flakyChannel();
    await handleIncomingEvent(
      messageEvent({ text: "http://localhost/recipe" }),
      createRouter(importing.channel),
    );
    expect(importing.sent[0]?.text).toBe(getBotMessages("he").importStartError);
  });

  it("answers callbacks with the unknown-action message when no handler matches", async () => {
    const ownerId = await createOwner();
    await prisma.botChat.create({
      data: { channel: "telegram", externalChatId: "777", ownerId },
    });
    const { channel, answers, sent } = fakeChannel();
    const event: IncomingCallbackEvent = {
      type: "callback",
      channel: "telegram",
      updateId: "2",
      chatId: "777",
      chatType: "private",
      userId: "777",
      callbackId: "cb-1",
      data: "shopping:add:recipe-1",
      displayName: "Meital",
      username: "meital",
      messageId: "10",
    };

    await handleIncomingEvent(event, createRouter(channel));

    expect(sent).toEqual([]);
    expect(answers).toEqual([
      { callbackId: "cb-1", text: getBotMessages("he").unknownAction },
    ]);
  });
});
