import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import type { BotConfig } from "../../config";
import { createChannelRegistry, createSingleChannelRegistry } from "../../core/channel-registry";
import type { BotChannel } from "../../core/types";
import { getBotMessages } from "../../i18n";

import {
  deliverImportRequest,
  reconcilePendingImportRequests,
  resetInterruptedNotifications,
} from "./notifications";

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

function fakeChannel(options: { fail?: boolean; name?: string } = {}) {
  const sent: Array<{ chatId: string; text: string }> = [];
  const channel: BotChannel = {
    name: options.name ?? "telegram",
    async sendMessage(chatId, message) {
      if (options.fail) throw new Error("Telegram is down");
      sent.push({ chatId, text: message.text });
    },
    async answerCallback() {},
  };
  return { channel, sent };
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

async function createOwnerAndChat(
  channelName: string = "telegram",
  externalChatId: string = "777",
) {
  const owner = await prisma.user.create({
    data: { username: "meital", email: "meital@example.com", displayName: "Meital", passwordHash: "scrypt$test" },
  });
  const chat = await prisma.botChat.create({
    data: {
      channel: channelName,
      externalChatId,
      ownerId: owner.id,
      displayName: "Meital",
      username: "meital",
    },
  });
  return { owner, chat };
}

async function createCompletedJob(
  ownerId: string,
  recipeId: string,
  submittedUrl = "https://www.facebook.com/somevideo",
) {
  return prisma.importJob.create({
    data: {
      ownerId,
      submittedUrl,
      inputChannel: "TELEGRAM",
      status: "COMPLETED",
      stage: "DONE",
      recipeId,
      completedAt: new Date("2026-12-16T10:00:00.000Z"),
    },
  });
}

async function createRecipe(ownerId: string) {
  return prisma.recipe.create({
    data: {
      ownerId,
      title: "קציצות",
      description: "קציצות עגולות",
      status: "NEEDS_REVIEW",
      language: "he",
      ingredients: {
        create: [{ position: 0, name: "בקר טחון", quantity: "500", unit: "גרם" }],
      },
      steps: {
        create: [{ position: 0, text: "מערבבים הכול ומטגנים." }],
      },
      sources: {
        create: [
          {
            platform: "facebook",
            sourceUrl: "https://www.facebook.com/somevideo",
            sourceType: "VIDEO",
            accessStatus: "SUCCESS",
          },
        ],
      },
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

describe("import notifications", () => {
  it("delivers the full recipe with origin and site links, once", async () => {
    const { owner, chat } = await createOwnerAndChat();
    const recipe = await createRecipe(owner.id);
    const job = await createCompletedJob(owner.id, recipe.id);
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
      select: { id: true },
    });
    const { channel, sent } = fakeChannel();
    const context = {
      config,
      messages: getBotMessages("he"),
      channels: createSingleChannelRegistry(channel),
      log: () => {},
    };

    expect(await deliverImportRequest(request.id, context)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].chatId).toBe("777");
    expect(sent[0].text).toContain("קציצות");
    expect(sent[0].text).toContain("500 גרם בקר טחון");
    expect(sent[0].text).toContain("מערבבים הכול ומטגנים.");
    expect(sent[0].text).toContain(`מקור: ${job.submittedUrl}`);
    expect(sent[0].text).toContain(`באתר: ${config.appBaseUrl}/recipes/${recipe.id}`);

    const stored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stored.status).toBe("SENT");
    expect(stored.notifiedAt).not.toBeNull();

    // A second delivery attempt for the same request must not send a duplicate message.
    expect(await deliverImportRequest(request.id, context)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it("sends a failure message when the job failed", async () => {
    const { owner, chat } = await createOwnerAndChat();
    const job = await prisma.importJob.create({
      data: {
        ownerId: owner.id,
        submittedUrl: "https://www.facebook.com/private-post",
        inputChannel: "TELEGRAM",
        status: "FAILED",
        stage: "EXTRACT",
        errorCode: "CAPTION_UNAVAILABLE",
        errorMessage: "unavailable",
        completedAt: new Date("2026-12-16T10:00:00.000Z"),
      },
    });
    await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
    });
    const { channel, sent } = fakeChannel();
    const context = {
      config,
      messages: getBotMessages("he"),
      channels: createSingleChannelRegistry(channel),
      log: () => {},
    };

    expect(await reconcilePendingImportRequests(context)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain(getBotMessages("he").importFailedHeading);
    expect(sent[0].text).toContain(getBotMessages("he").importErrors.CAPTION_UNAVAILABLE);
    expect(sent[0].text).toContain(`מקור: ${job.submittedUrl}`);
    expect(sent[0].text).toContain(`${config.appBaseUrl}/import/${job.id}`);
  });

  it("retries a failed send and can mark the request failed after the attempt cap", async () => {
    const { owner, chat } = await createOwnerAndChat();
    const recipe = await createRecipe(owner.id);
    const job = await createCompletedJob(owner.id, recipe.id);
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
      select: { id: true },
    });

    const failing = fakeChannel({ fail: true });
    expect(
      await deliverImportRequest(request.id, {
        config,
        messages: getBotMessages("he"),
        channels: createSingleChannelRegistry(failing.channel),
        log: () => {},
        maxAttempts: 1,
      }),
    ).toBe(false);

    const stored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stored.status).toBe("FAILED");
    expect(stored.attempts).toBe(1);
    expect(stored.lastError).toContain("Telegram is down");
  });

  it("sends a fallback message when building the import result fails", async () => {
    const { owner, chat } = await createOwnerAndChat();
    const job = await prisma.importJob.create({
      data: {
        ownerId: owner.id,
        submittedUrl: "https://example.com/recipe",
        inputChannel: "TELEGRAM",
        status: "FAILED",
        stage: "EXTRACT",
        errorCode: "UNKNOWN",
        errorMessage: "boom",
        completedAt: new Date("2026-12-16T10:00:00.000Z"),
      },
    });
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
      select: { id: true },
    });
    const { channel, sent } = fakeChannel();
    const baseMessages = getBotMessages("he");
    const brokenMessages = Object.defineProperty({ ...baseMessages }, "importErrors", {
      get() {
        throw new Error("broken dictionary");
      },
    }) as typeof baseMessages;
    const context = {
      config,
      messages: brokenMessages,
      channels: createSingleChannelRegistry(channel),
      log: () => {},
    };

    expect(await deliverImportRequest(request.id, context)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe(
      baseMessages.importResultError(`${config.appBaseUrl}/import/${job.id}`),
    );

    const stored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stored.status).toBe("SENT");
  });

  it("does not deliver a result to a chat whose owner was disabled", async () => {
    const { owner, chat } = await createOwnerAndChat();
    const recipe = await createRecipe(owner.id);
    const job = await createCompletedJob(owner.id, recipe.id);
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
      select: { id: true },
    });
    await prisma.user.update({ where: { id: owner.id }, data: { disabledAt: new Date() } });

    const { channel, sent } = fakeChannel();
    const context = {
      config,
      messages: getBotMessages("he"),
      channels: createSingleChannelRegistry(channel),
      log: () => {},
    };

    expect(await deliverImportRequest(request.id, context)).toBe(false);
    expect(sent).toHaveLength(0);
    const stored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stored.status).toBe("FAILED");
  });

  it("returns interrupted SENDING requests to PENDING on startup", async () => {
    const { owner, chat } = await createOwnerAndChat();
    const recipe = await createRecipe(owner.id);
    const job = await createCompletedJob(owner.id, recipe.id);
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id, status: "SENDING" },
      select: { id: true },
    });

    const { channel } = fakeChannel();
    expect(
      await resetInterruptedNotifications(createSingleChannelRegistry(channel)),
    ).toBe(1);
    const stored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stored.status).toBe("PENDING");
  });

  it("routes a result through the channel recorded on the chat", async () => {
    const { owner, chat } = await createOwnerAndChat("whatsapp", "972501234567");
    const recipe = await createRecipe(owner.id);
    const job = await createCompletedJob(owner.id, recipe.id);
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
      select: { id: true },
    });

    const telegram = fakeChannel();
    const whatsapp = fakeChannel({ name: "whatsapp" });
    const context = {
      config,
      messages: getBotMessages("he"),
      channels: createChannelRegistry([telegram.channel, whatsapp.channel]),
      log: () => {},
    };

    expect(await deliverImportRequest(request.id, context)).toBe(true);
    expect(whatsapp.sent).toEqual([
      { chatId: "972501234567", text: expect.stringContaining("קציצות") },
    ]);
    expect(telegram.sent).toHaveLength(0);
  });

  it("ignores requests for channels this process does not serve", async () => {
    const { owner, chat } = await createOwnerAndChat("whatsapp", "972501234567");
    const recipe = await createRecipe(owner.id);
    const job = await createCompletedJob(owner.id, recipe.id);
    const request = await prisma.botImportRequest.create({
      data: { chatId: chat.id, jobId: job.id },
      select: { id: true },
    });

    const telegram = fakeChannel();
    const context = {
      config,
      messages: getBotMessages("he"),
      channels: createChannelRegistry([telegram.channel]),
      log: () => {},
    };

    expect(await reconcilePendingImportRequests(context)).toBe(0);
    expect(telegram.sent).toHaveLength(0);
    const stored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: request.id },
    });
    expect(stored.status).toBe("PENDING");
  });

  it("only resets interrupted sends for channels this process serves", async () => {
    const { owner, chat: telegramChat } = await createOwnerAndChat("telegram", "777");
    const whatsappChat = await prisma.botChat.create({
      data: { channel: "whatsapp", externalChatId: "972501234567", ownerId: owner.id },
    });
    const recipe = await createRecipe(owner.id);
    const telegramJob = await createCompletedJob(owner.id, recipe.id);
    const whatsappJob = await createCompletedJob(owner.id, recipe.id);
    const telegramRequest = await prisma.botImportRequest.create({
      data: { chatId: telegramChat.id, jobId: telegramJob.id, status: "SENDING" },
    });
    const whatsappRequest = await prisma.botImportRequest.create({
      data: { chatId: whatsappChat.id, jobId: whatsappJob.id, status: "SENDING" },
    });

    const { channel } = fakeChannel();
    expect(
      await resetInterruptedNotifications(createSingleChannelRegistry(channel)),
    ).toBe(1);

    const telegramStored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: telegramRequest.id },
    });
    const whatsappStored = await prisma.botImportRequest.findUniqueOrThrow({
      where: { id: whatsappRequest.id },
    });
    expect(telegramStored.status).toBe("PENDING");
    expect(whatsappStored.status).toBe("SENDING");
  });
});
