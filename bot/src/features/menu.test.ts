import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { createCallbackRegistry } from "../callbacks";
import { getBotCommandMenu } from "../commands";
import type { BotConfig } from "../config";
import { handleIncomingEvent } from "../core/router";
import type { BotChannel, IncomingCallbackEvent, IncomingMessageEvent, OutgoingMessage } from "../core/types";
import { getBotMessages } from "../i18n";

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

const messages = getBotMessages("he");

function fakeChannel(name: string = "telegram") {
  const sent: Array<{ chatId: string; message: OutgoingMessage }> = [];
  const answers: Array<{ callbackId: string; text: string | undefined }> = [];
  const channel: BotChannel = {
    name,
    async sendMessage(chatId, message) {
      sent.push({ chatId, message });
    },
    async answerCallback(callbackId, text) {
      answers.push({ callbackId, text });
    },
  };
  return { channel, sent, answers };
}

function messageEvent(
  text: string,
  overrides: Partial<IncomingMessageEvent> = {},
): IncomingMessageEvent {
  return {
    type: "message",
    channel: "telegram",
    updateId: "1",
    chatId: "777",
    chatType: "private",
    userId: "777",
    text,
    displayName: "Meital",
    username: "meital",
    chatTitle: null,
    messageId: "10",
    ...overrides,
  };
}

function callbackEvent(data: string): IncomingCallbackEvent {
  return {
    type: "callback",
    channel: "telegram",
    updateId: "2",
    chatId: "777",
    chatType: "private",
    userId: "777",
    callbackId: "cb-1",
    data,
    displayName: "Meital",
    username: "meital",
    messageId: "10",
  };
}

function createRouter(channel: BotChannel) {
  return {
    channel,
    config,
    messages,
    callbacks: createCallbackRegistry(),
    log: () => {},
  };
}

beforeEach(async () => {
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
});

async function createLinkedOwner(): Promise<string> {
  const user = await prisma.user.create({
    data: { username: "meital", email: "meital@example.com", displayName: "Meital", passwordHash: "scrypt$test" },
    select: { id: true },
  });
  await prisma.botChat.create({
    data: { channel: "telegram", externalChatId: "777", ownerId: user.id },
  });
  return user.id;
}

describe("Savi main menu", () => {
  it("sends the command overview with navigation buttons on /help and /start", async () => {
    await createLinkedOwner();
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent("/help"), router);
    await handleIncomingEvent(messageEvent("/start"), router);

    expect(sent).toHaveLength(2);
    for (const entry of sent) {
      expect(entry.message.text).toBe(messages.help);

      const buttons = entry.message.inlineKeyboard?.flat() ?? [];
      expect(buttons.map((button) => button.callbackData)).toEqual(
        expect.arrayContaining(["menu:import", "menu:search", "menu:done", "menu:remove"]),
      );
      expect(buttons.map((button) => button.url)).toEqual(
        expect.arrayContaining([
          `${config.appBaseUrl}/`,
          `${config.appBaseUrl}/trash`,
          `${config.appBaseUrl}/settings/telegram`,
        ]),
      );
    }
  });

  it("sends the same navigation menu for plain text in a linked private chat", async () => {
    await createLinkedOwner();
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(messageEvent("שלום"), createRouter(channel));

    expect(sent[0].message.text).toBe(messages.help);
    expect(sent[0].message.inlineKeyboard?.flat().length).toBeGreaterThan(0);
  });

  it("answers menu callbacks with a short prompt and a way back", async () => {
    await createLinkedOwner();
    const { channel, sent, answers } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(callbackEvent("menu:import"), router);
    await handleIncomingEvent(callbackEvent("menu:search"), router);
    await handleIncomingEvent(callbackEvent("menu:done"), router);
    await handleIncomingEvent(callbackEvent("menu:remove"), router);

    expect(answers.map((answer) => answer.text)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(sent.map((entry) => entry.message.text)).toEqual([
      messages.importPrompt,
      messages.recipeUsage,
      messages.recipeDoneUsage,
      messages.recipeRemoveUsage,
    ]);
    for (const entry of sent) {
      expect(entry.message.inlineKeyboard?.[0]?.[0]?.callbackData).toBe("menu:help");
    }
  });

  it("offers the same import prompt from the /import command", async () => {
    await createLinkedOwner();
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(messageEvent("/import"), createRouter(channel));

    expect(sent[0].message.text).toBe(messages.importPrompt);
    expect(sent[0].message.inlineKeyboard?.[0]?.[0]?.callbackData).toBe("menu:help");
  });

  it("registers a localized, tappable command list with Telegram", () => {
    const menu = getBotCommandMenu(messages);

    expect(menu.map((entry) => entry.command)).toEqual([
      "start",
      "help",
      "import",
      "recipe",
      "shopping",
      "done",
      "remove",
      "link",
    ]);
    expect(menu.find((entry) => entry.command === "import")?.description).toBe(
      messages.commandDescriptions.import,
    );
  });

  it("re-sends the menu from its home button", async () => {
    await createLinkedOwner();
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(callbackEvent("menu:help"), createRouter(channel));

    expect(sent[0].message.text).toBe(messages.help);
    expect(sent[0].message.inlineKeyboard?.flat().length).toBeGreaterThan(0);
  });

  it("keeps unlinked chats on the connect instructions instead of the menu", async () => {
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(messageEvent("/help"), createRouter(channel));

    expect(sent[0].message.text).toContain(`${config.appBaseUrl}/settings/telegram`);
    expect(sent[0].message.inlineKeyboard).toBeUndefined();
  });

  it("sends the channel-specific connect page for unlinked WhatsApp chats", async () => {
    const { channel, sent } = fakeChannel("whatsapp");

    await handleIncomingEvent(
      messageEvent("/help", { channel: "whatsapp", chatId: "972501234567" }),
      createRouter(channel),
    );

    expect(sent[0].message.text).toContain(`${config.appBaseUrl}/settings`);
    expect(sent[0].message.text).not.toContain(`${config.appBaseUrl}/settings/telegram`);
  });
});
