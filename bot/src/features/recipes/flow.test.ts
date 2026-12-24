import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { createRecipe } from "@/server/recipes/service";
import { parseRecipeFormData } from "@/server/recipes/schema";
import { createShoppingList } from "@/server/shopping-list/service";

import { createCallbackRegistry } from "../../callbacks";
import type { BotConfig } from "../../config";
import { handleIncomingEvent } from "../../core/router";
import type {
  BotChannel,
  IncomingCallbackEvent,
  IncomingMessageEvent,
  OutgoingMessage,
} from "../../core/types";
import { getBotMessages } from "../../i18n";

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

function fakeChannel() {
  const sent: Array<{ chatId: string; message: OutgoingMessage }> = [];
  const answers: Array<{ callbackId: string; text: string | undefined }> = [];
  const channel: BotChannel = {
    name: "telegram",
    async sendMessage(chatId, message) {
      sent.push({ chatId, message });
    },
    async answerCallback(callbackId, text) {
      answers.push({ callbackId, text });
    },
  };
  return { channel, sent, answers };
}

function messageEvent(overrides: Partial<IncomingMessageEvent> = {}): IncomingMessageEvent {
  return {
    type: "message",
    channel: "telegram",
    updateId: "1",
    chatId: "777",
    chatType: "private",
    userId: "777",
    text: "/recipe",
    displayName: "Meital",
    username: "meital",
    chatTitle: null,
    messageId: "10",
    ...overrides,
  };
}

function callbackEvent(
  data: string,
  overrides: Partial<IncomingCallbackEvent> = {},
): IncomingCallbackEvent {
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
    ...overrides,
  };
}

async function resetDatabase(): Promise<void> {
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.shoppingListItem.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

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

async function createTestRecipe(
  ownerId: string,
  title: string,
  sourceUrl: string,
  ingredients: Array<{ name: string; quantity?: string; unit?: string }> = [],
): Promise<string> {
  const form = new FormData();
  form.set("title", title);
  form.set("sourceUrl", sourceUrl);
  form.set(
    "ingredients",
    JSON.stringify(
      ingredients.map((ingredient) => ({
        name: ingredient.name,
        quantity: ingredient.quantity ?? "",
        unit: ingredient.unit ?? "",
        notes: "",
        isOptional: false,
        confidence: null,
      })),
    ),
  );
  form.set("steps", "[]");

  const parsed = parseRecipeFormData(form);
  if (!parsed.ok) throw new Error(parsed.message);
  return createRecipe(ownerId, parsed.data);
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

function recipeLink(recipeId: string): string {
  return `${config.appBaseUrl}/recipes/${recipeId}`;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("recipe commands", () => {
  it("sends a unique name match with the full recipe, both links, and action buttons", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "קציצות",
      "https://example.com/meatballs",
    );
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/recipe קציצות" }),
      createRouter(channel),
    );

    expect(sent).toHaveLength(1);
    const message = sent[0].message;
    expect(message.text).toContain("🍽 קציצות");
    expect(message.text).toContain(`באתר: ${recipeLink(recipeId)}`);
    expect(message.text).toContain("מקור: https://example.com/meatballs");

    const callbackData = message.inlineKeyboard
      ?.flat()
      .map((button) => button.callbackData)
      .filter(Boolean);
    expect(callbackData).toContain(`recipe:done:${recipeId}`);
    expect(callbackData).toContain(`recipe:remove:${recipeId}`);
    expect(callbackData).toContain("menu:search");
    expect(callbackData).toContain("menu:help");
  });

  it("lists duplicate names with both links and fetches the recipe chosen by number", async () => {
    const ownerId = await createLinkedOwner();
    const older = await createTestRecipe(ownerId, "קציצות", "https://example.com/older");
    const newer = await createTestRecipe(ownerId, "קציצות", "https://example.com/newer");
    // Make the order deterministic: newest first, so `older` is choice number 2.
    await prisma.recipe.update({
      where: { id: older },
      data: { createdAt: new Date("2026-01-01T10:00:00Z") },
    });
    await prisma.recipe.update({
      where: { id: newer },
      data: { createdAt: new Date("2026-01-02T10:00:00Z") },
    });

    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "/recipe קציצות" }), router);

    expect(sent).toHaveLength(1);
    expect(sent[0].message.text).toContain(messages.recipeChoicesHeading("קציצות", 2));
    expect(sent[0].message.text).toContain("1. קציצות");
    expect(sent[0].message.text).toContain("2. קציצות");
    expect(sent[0].message.text).toContain(`באתר: ${recipeLink(newer)}`);
    expect(sent[0].message.text).toContain("מקור: https://example.com/newer");
    expect(sent[0].message.text).toContain(`באתר: ${recipeLink(older)}`);
    expect(sent[0].message.text).toContain("מקור: https://example.com/older");
    expect(sent[0].message.text).toContain(messages.recipeChoicesHint);

    const choiceCallbacks = sent[0].message.inlineKeyboard
      ?.flat()
      .map((button) => button.callbackData)
      .filter(Boolean);
    expect(choiceCallbacks).toContain(`recipe:view:${newer}`);
    expect(choiceCallbacks).toContain(`recipe:view:${older}`);
    expect(choiceCallbacks).toContain("menu:help");

    await handleIncomingEvent(messageEvent({ text: "2" }), router);

    expect(sent).toHaveLength(2);
    const selected = sent[1].message.text;
    expect(selected).toContain(`באתר: ${recipeLink(older)}`);
    expect(selected).toContain("מקור: https://example.com/older");
    expect(selected).not.toContain("https://example.com/newer");
  });

  it("accepts the full recipe name when the matches have different names", async () => {
    const ownerId = await createLinkedOwner();
    const dates = await createTestRecipe(ownerId, "עוגת תמרים", "https://example.com/dates");
    const chocolate = await createTestRecipe(
      ownerId,
      "עוגת שוקולד",
      "https://example.com/chocolate",
    );

    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "/recipe עוגת" }), router);
    expect(sent[0].message.text).toContain("עוגת תמרים");
    expect(sent[0].message.text).toContain("עוגת שוקולד");

    await handleIncomingEvent(messageEvent({ text: "עוגת שוקולד" }), router);

    expect(sent).toHaveLength(2);
    expect(sent[1].message.text).toContain("🍽 עוגת שוקולד");
    expect(sent[1].message.text).toContain(`באתר: ${recipeLink(chocolate)}`);
    expect(sent[1].message.text).toContain("מקור: https://example.com/chocolate");
    expect(sent[1].message.text).not.toContain(`/recipes/${dates}`);
  });

  it("asks for a number when the typed full name is still shared by several recipes", async () => {
    const ownerId = await createLinkedOwner();
    const first = await createTestRecipe(ownerId, "קציצות", "https://example.com/one");
    const second = await createTestRecipe(ownerId, "קציצות", "https://example.com/two");
    await prisma.recipe.update({
      where: { id: first },
      data: { createdAt: new Date("2026-01-01T10:00:00Z") },
    });
    await prisma.recipe.update({
      where: { id: second },
      data: { createdAt: new Date("2026-01-02T10:00:00Z") },
    });

    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "/recipe קציצות" }), router);
    await handleIncomingEvent(messageEvent({ text: "קציצות" }), router);

    expect(sent[1].message.text).toBe(messages.recipeSelectionAmbiguous);

    await handleIncomingEvent(messageEvent({ text: "1" }), router);
    expect(sent[2].message.text).toContain(`באתר: ${recipeLink(second)}`);
  });

  it("fetches a recipe when its choice-list button is pressed", async () => {
    const ownerId = await createLinkedOwner();
    const older = await createTestRecipe(ownerId, "קציצות", "https://example.com/older");
    const newer = await createTestRecipe(ownerId, "קציצות", "https://example.com/newer");
    await prisma.recipe.update({
      where: { id: older },
      data: { createdAt: new Date("2026-01-01T10:00:00Z") },
    });
    await prisma.recipe.update({
      where: { id: newer },
      data: { createdAt: new Date("2026-01-02T10:00:00Z") },
    });

    const { channel, sent, answers } = fakeChannel();
    await handleIncomingEvent(
      callbackEvent(`recipe:view:${older}`),
      createRouter(channel),
    );

    expect(sent[0].message.text).toContain(`באתר: ${recipeLink(older)}`);
    expect(sent[0].message.text).toContain("מקור: https://example.com/older");
    expect(answers[0]).toEqual({ callbackId: "cb-1", text: undefined });
  });

  it("answers a group-chat choice reply instead of dropping it as chatter", async () => {
    const ownerId = await createLinkedOwner();
    const first = await createTestRecipe(ownerId, "קציצות", "https://example.com/one");
    const second = await createTestRecipe(ownerId, "קציצות", "https://example.com/two");
    await prisma.recipe.update({
      where: { id: first },
      data: { createdAt: new Date("2026-01-01T10:00:00Z") },
    });
    await prisma.recipe.update({
      where: { id: second },
      data: { createdAt: new Date("2026-01-02T10:00:00Z") },
    });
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
    const groupMessage = (text: string) =>
      messageEvent({
        chatId: "-100123",
        chatType: "group",
        chatTitle: "המשפחה",
        text,
      });

    await handleIncomingEvent(groupMessage("/recipe קציצות"), router);
    expect(sent).toHaveLength(1);

    await handleIncomingEvent(groupMessage("2"), router);
    expect(sent).toHaveLength(2);
    expect(sent[1].message.text).toContain(`באתר: ${recipeLink(first)}`);
  });

  it("marks a recipe done by recording a successful cooking attempt", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "עוגת תמרים",
      "https://example.com/dates",
    );
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/done עוגת תמרים" }),
      createRouter(channel),
    );

    const attempts = await prisma.cookingAttempt.findMany({ where: { recipeId } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0].outcome).toBe("SUCCESSFUL");
    expect(attempts[0].ownerId).toBe(ownerId);
    expect(sent[0].message.text).toContain(messages.recipeDone("עוגת תמרים", recipeLink(recipeId)));
  });

  it("moves a recipe to the trash on /remove without permanently deleting it", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "עוגת שוקולד",
      "https://example.com/chocolate",
    );
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/remove עוגת שוקולד" }),
      createRouter(channel),
    );

    const recipe = await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } });
    expect(recipe.deletedAt).not.toBeNull();
    expect(sent[0].message.text).toContain(
      messages.recipeRemoved("עוגת שוקולד", recipeLink(recipeId)),
    );

    // A trashed recipe is no longer offered by the lookup.
    await handleIncomingEvent(
      messageEvent({ text: "/recipe עוגת שוקולד" }),
      createRouter(channel),
    );
    expect(sent[1].message.text).toBe(messages.recipeNotFound("עוגת שוקולד"));
  });

  it("uses the numbered choice flow for /done and /remove too", async () => {
    const ownerId = await createLinkedOwner();
    const older = await createTestRecipe(ownerId, "קציצות", "https://example.com/older");
    const newer = await createTestRecipe(ownerId, "קציצות", "https://example.com/newer");
    await prisma.recipe.update({
      where: { id: older },
      data: { createdAt: new Date("2026-01-01T10:00:00Z") },
    });
    await prisma.recipe.update({
      where: { id: newer },
      data: { createdAt: new Date("2026-01-02T10:00:00Z") },
    });

    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "/done קציצות" }), router);
    await handleIncomingEvent(messageEvent({ text: "2" }), router);

    expect(await prisma.cookingAttempt.count({ where: { recipeId: older } })).toBe(1);
    expect(await prisma.cookingAttempt.count({ where: { recipeId: newer } })).toBe(0);
    expect(sent[1].message.text).toBe(messages.recipeDone("קציצות", recipeLink(older)));

    await handleIncomingEvent(messageEvent({ text: "/remove קציצות" }), router);
    await handleIncomingEvent(messageEvent({ text: "1" }), router);

    expect((await prisma.recipe.findUniqueOrThrow({ where: { id: newer } })).deletedAt).not.toBeNull();
    expect((await prisma.recipe.findUniqueOrThrow({ where: { id: older } })).deletedAt).toBeNull();
  });

  it("asks an unlinked chat to connect before running a recipe command", async () => {
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/recipe קציצות" }),
      createRouter(channel),
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].message.text).toContain(`${config.appBaseUrl}/settings/telegram`);
  });

  it("explains usage and the empty selection message for missing/invalid input", async () => {
    await createLinkedOwner();
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "/recipe" }), router);
    expect(sent[0].message.text).toBe(messages.recipeUsage);

    await handleIncomingEvent(messageEvent({ text: "/done" }), router);
    expect(sent[1].message.text).toBe(messages.recipeDoneUsage);

    await handleIncomingEvent(messageEvent({ text: "/remove" }), router);
    expect(sent[2].message.text).toBe(messages.recipeRemoveUsage);

    await handleIncomingEvent(messageEvent({ text: "/shopping" }), router);
    expect(sent[3].message.text).toBe(messages.recipeShoppingUsage);
  });
});

describe("recipe action callbacks", () => {
  it("marks the recipe done from an inline button", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "עוגת תמרים",
      "https://example.com/dates",
    );
    const { channel, sent, answers } = fakeChannel();

    await handleIncomingEvent(
      callbackEvent(`recipe:done:${recipeId}`),
      createRouter(channel),
    );

    const attempts = await prisma.cookingAttempt.findMany({ where: { recipeId } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0].outcome).toBe("SUCCESSFUL");
    expect(sent[0].message.text).toContain(
      messages.recipeDone("עוגת תמרים", recipeLink(recipeId)),
    );
    expect(answers[0]).toEqual({ callbackId: "cb-1", text: undefined });
  });

  it("removes the recipe from an inline button and is owner-scoped", async () => {
    const ownerId = await createLinkedOwner();
    const strangerId = await prisma.user.create({
      data: { username: "stranger", email: "stranger@example.com", displayName: "Stranger", passwordHash: "scrypt$test" },
      select: { id: true },
    });
    const recipeId = await createTestRecipe(
      strangerId.id,
      "עוגת שוקולד",
      "https://example.com/chocolate",
    );
    const { channel, answers } = fakeChannel();

    await handleIncomingEvent(
      callbackEvent(`recipe:remove:${recipeId}`),
      createRouter(channel),
    );

    expect((await prisma.recipe.findUniqueOrThrow({ where: { id: recipeId } })).deletedAt).toBeNull();
    expect(answers[0]).toEqual({ callbackId: "cb-1", text: messages.recipeUnavailable });

    // The owner can remove their own recipe.
    const ownedRecipeId = await createTestRecipe(
      ownerId,
      "עוגת שוקולד",
      "https://example.com/chocolate",
    );
    await handleIncomingEvent(
      callbackEvent(`recipe:remove:${ownedRecipeId}`, { callbackId: "cb-2" }),
      createRouter(channel),
    );
    expect(
      (await prisma.recipe.findUniqueOrThrow({ where: { id: ownedRecipeId } })).deletedAt,
    ).not.toBeNull();
  });
});

describe("shopping list command and button", () => {
  it("adds a recipe's ingredients to a new default list on /shopping", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "קציצות",
      "https://example.com/meatballs",
      [
        { name: "בשר", quantity: "500", unit: "גרם" },
        { name: "בצל", quantity: "1" },
      ],
    );
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/shopping קציצות" }),
      createRouter(channel),
    );

    const lists = await prisma.shoppingList.findMany({
      where: { ownerId },
      include: { items: true },
    });
    expect(lists).toHaveLength(1);
    expect(lists[0].items).toHaveLength(2);
    expect(lists[0].items.map((item) => item.recipeId)).toEqual([recipeId, recipeId]);

    expect(sent).toHaveLength(1);
    expect(sent[0].message.text).toBe(
      messages.recipeShoppingCreated("קציצות", lists[0].name, 2),
    );
    const buttonUrls = sent[0].message.inlineKeyboard?.flat().map((button) => button.url);
    expect(buttonUrls).toContain(`${config.appBaseUrl}/shopping-list/${lists[0].id}`);
  });

  it("merges into the existing current list and reports already-present ingredients", async () => {
    const ownerId = await createLinkedOwner();
    await createTestRecipe(
      ownerId,
      "עוגה",
      "https://example.com/cake",
      [{ name: "קמח", quantity: "2", unit: "כוסות" }],
    );
    const listId = await createShoppingList(ownerId, "קניות לשבוע");
    const { channel, sent } = fakeChannel();
    const router = createRouter(channel);

    await handleIncomingEvent(messageEvent({ text: "/shopping עוגה" }), router);

    expect(await prisma.shoppingList.count({ where: { ownerId } })).toBe(1);
    expect(await prisma.shoppingListItem.count({ where: { listId } })).toBe(1);
    expect(sent[0].message.text).toBe(
      messages.recipeShoppingAdded("עוגה", "קניות לשבוע", 1),
    );

    await handleIncomingEvent(messageEvent({ text: "/shopping עוגה" }), router);

    expect(await prisma.shoppingListItem.count({ where: { listId } })).toBe(1);
    expect(sent[1].message.text).toBe(
      messages.recipeShoppingAlready("עוגה", "קניות לשבוע"),
    );
  });

  it("adds the recipe from its inline shopping button", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "סלט",
      "https://example.com/salad",
      [{ name: "מלפפון", quantity: "2" }],
    );
    const { channel, sent, answers } = fakeChannel();

    await handleIncomingEvent(
      callbackEvent(`recipe:shopping:${recipeId}`),
      createRouter(channel),
    );

    expect(await prisma.shoppingListItem.count({ where: { recipeId } })).toBe(1);
    expect(sent[0].message.text).toContain("סלט");
    expect(answers[0]).toEqual({ callbackId: "cb-1", text: undefined });
  });

  it("explains an empty recipe and creates no empty list", async () => {
    const ownerId = await createLinkedOwner();
    const recipeId = await createTestRecipe(
      ownerId,
      "מים",
      "https://example.com/water",
    );
    const { channel, sent } = fakeChannel();

    await handleIncomingEvent(
      messageEvent({ text: "/shopping מים" }),
      createRouter(channel),
    );

    expect(sent[0].message.text).toBe(messages.recipeShoppingEmpty("מים"));
    expect(await prisma.shoppingList.count({ where: { ownerId } })).toBe(0);
    expect(await prisma.shoppingListItem.count({ where: { recipeId } })).toBe(0);
  });
});
