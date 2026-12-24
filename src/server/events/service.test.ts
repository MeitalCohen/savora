import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import type { FetchLike, FetchResponseLike } from "@/server/import/fetcher";
import { processImportJob } from "@/server/import/pipeline";
import { submitImport } from "@/server/import/service";

import { isRabbitMqConfigured, readRabbitMqConfig } from "./config";
import {
  buildBotImportEventPayload,
  dispatchBotImportEvent,
  enqueueBotImportEvent,
  processPendingBotImportEvents,
  shouldPublishBotEvent,
  type BotImportEventPublishInput,
  type BotImportEventPublisher,
} from "./service";

const RABBITMQ_URL = "amqp://recipe:recipe@localhost:5672/";
const APP_BASE_URL = "https://recipes.example";

const ENV_KEYS = ["RABBITMQ_URL", "RABBITMQ_EXCHANGE", "APP_BASE_URL"] as const;
const originalEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

const RECIPE_HTML = `<!doctype html>
<html lang="he">
  <head>
    <title>עוגת תפוזים</title>
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Recipe",
        "name": "עוגת תפוזים",
        "recipeIngredient": ["2 כוסות קמח"],
        "recipeInstructions": ["לערבב ולאפות"]
      }
    </script>
  </head>
  <body></body>
</html>`;

function fakeResponse(body: string): FetchResponseLike {
  return {
    status: 200,
    headers: {
      get: (name) => (name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null),
    },
    body: new Response(body).body as ReadableStream<Uint8Array>,
  };
}

function htmlFetcher(html: string): FetchLike {
  return async () => fakeResponse(html);
}

type PublishCall = BotImportEventPublishInput;

function fakePublisher(
  responder?: (call: PublishCall, attempt: number) => void | Promise<void>,
): { calls: PublishCall[]; publish: BotImportEventPublisher } {
  const calls: PublishCall[] = [];
  const publish: BotImportEventPublisher = async (input) => {
    calls.push(input);
    await responder?.(input, calls.length);
  };
  return { calls, publish };
}

async function resetDatabase(): Promise<void> {
  await prisma.botImportEvent.deleteMany();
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

async function createUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

async function createJob(
  ownerId: string,
  options: {
    inputChannel?: "BOT" | "WEBSITE" | "TELEGRAM" | "OTHER";
    status?: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "BLOCKED";
    submittedUrl?: string;
    errorCode?: string | null;
    errorMessage?: string | null;
    completedAt?: Date | null;
  } = {},
): Promise<string> {
  const job = await prisma.importJob.create({
    data: {
      ownerId,
      submittedUrl: options.submittedUrl ?? "https://example.com/orange-cake",
      inputChannel: options.inputChannel ?? "BOT",
      status: options.status ?? "COMPLETED",
      completedAt: options.completedAt ?? new Date("2026-12-16T10:00:00Z"),
      errorCode: options.errorCode ?? null,
      errorMessage: options.errorMessage ?? null,
    },
    select: { id: true },
  });
  return job.id;
}

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(async () => {
  await resetDatabase();
  setEnv("RABBITMQ_URL", RABBITMQ_URL);
  setEnv("APP_BASE_URL", APP_BASE_URL);
  setEnv("RABBITMQ_EXCHANGE", undefined);
});

afterEach(() => {
  for (const key of ENV_KEYS) setEnv(key, originalEnv[key]);
});

afterAll(async () => {
  await resetDatabase();
});

describe("RabbitMQ config", () => {
  it("is disabled without RABBITMQ_URL and defaults the exchange", () => {
    const env = { RABBITMQ_URL: "" };
    expect(isRabbitMqConfigured(env)).toBe(false);
    expect(readRabbitMqConfig(env)).toBeNull();
    expect(readRabbitMqConfig({ RABBITMQ_URL })).toEqual({
      url: RABBITMQ_URL,
      exchange: "savora.events",
    });
    expect(
      readRabbitMqConfig({ RABBITMQ_URL, RABBITMQ_EXCHANGE: "custom.events" }),
    ).toEqual({ url: RABBITMQ_URL, exchange: "custom.events" });
  });

  it("rejects non-AMQP URLs", () => {
    expect(() => readRabbitMqConfig({ RABBITMQ_URL: "http://localhost:5672" })).toThrow(
      "RABBITMQ_URL must use amqp:// or amqps://.",
    );
    expect(() => readRabbitMqConfig({ RABBITMQ_URL: "not a url" })).toThrow(
      "RABBITMQ_URL is not a valid URL.",
    );
  });

  it("only the bot channel should publish events", () => {
    expect(shouldPublishBotEvent("BOT")).toBe(true);
    expect(shouldPublishBotEvent("WEBSITE")).toBe(false);
    expect(shouldPublishBotEvent("TELEGRAM")).toBe(false);
    expect(shouldPublishBotEvent("OTHER")).toBe(false);
  });
});

describe("event enqueueing", () => {
  it("enqueues for bot API imports only when RabbitMQ is configured", async () => {
    const userId = await createUser();

    const bot = await submitImport({
      ownerId: userId,
      url: "https://example.com/bot-recipe",
      inputChannel: "BOT",
    });
    expect(bot.ok).toBe(true);
    if (bot.ok) {
      expect(await prisma.botImportEvent.count({ where: { jobId: bot.jobId } })).toBe(1);
    }

    const website = await submitImport({
      ownerId: userId,
      url: "https://example.com/web-recipe",
      inputChannel: "WEBSITE",
    });
    const telegram = await submitImport({
      ownerId: userId,
      url: "https://example.com/telegram-recipe",
      inputChannel: "TELEGRAM",
    });
    expect(website.ok).toBe(true);
    expect(telegram.ok).toBe(true);
    if (website.ok) {
      expect(await prisma.botImportEvent.count({ where: { jobId: website.jobId } })).toBe(0);
    }
    if (telegram.ok) {
      expect(await prisma.botImportEvent.count({ where: { jobId: telegram.jobId } })).toBe(0);
    }

    setEnv("RABBITMQ_URL", undefined);
    const unconfigured = await submitImport({
      ownerId: userId,
      url: "https://example.com/no-broker-recipe",
      inputChannel: "BOT",
    });
    expect(unconfigured.ok).toBe(true);
    if (unconfigured.ok) {
      expect(await prisma.botImportEvent.count({ where: { jobId: unconfigured.jobId } })).toBe(0);
    }
  });

  it("keeps a single outbox row when enqueued twice", async () => {
    const userId = await createUser();
    const jobId = await createJob(userId);

    await enqueueBotImportEvent(jobId);
    await enqueueBotImportEvent(jobId);

    expect(await prisma.botImportEvent.count({ where: { jobId } })).toBe(1);
  });
});

describe("event publishing", () => {
  it("publishes import.completed with the recipe id and both links", async () => {
    const userId = await createUser();
    const jobId = await createJob(userId);
    await enqueueBotImportEvent(jobId);
    const fake = fakePublisher();

    const stats = await dispatchBotImportEvent(jobId, {
      publish: fake.publish,
      now: new Date("2027-01-01T10:00:00Z"),
    });

    expect(stats).toMatchObject({ attempted: 1, published: 1, retrying: 0, failed: 0 });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({
      routingKey: "import.completed",
      messageId: jobId,
      headers: { "x-savora-event": "import.completed" },
      payload: {
        schemaVersion: 1,
        event: "import.completed",
        recipeId: jobId,
        jobId,
        status: "completed",
        sourceUrl: "https://example.com/orange-cake",
        ownerId: userId,
        recipeUrl: `${APP_BASE_URL}/recipes/${jobId}`,
        jobUrl: `${APP_BASE_URL}/import/${jobId}`,
        errorCode: null,
        errorMessage: null,
        finishedAt: "2026-12-16T10:00:00.000Z",
      },
    });

    const event = await prisma.botImportEvent.findUniqueOrThrow({ where: { jobId } });
    expect(event).toMatchObject({ status: "PUBLISHED", attempts: 1 });
    expect(event.publishedAt).not.toBeNull();
  });

  it("publishes import.failed with the error and no recipe link", async () => {
    const userId = await createUser();
    const jobId = await createJob(userId, {
      status: "FAILED",
      errorCode: "RECIPE_NOT_FOUND",
      errorMessage: "לא נמצא מתכון",
    });
    await enqueueBotImportEvent(jobId);
    const fake = fakePublisher();

    const stats = await dispatchBotImportEvent(jobId, {
      publish: fake.publish,
      now: new Date("2027-01-01T10:00:00Z"),
    });

    expect(stats).toMatchObject({ published: 1 });
    expect(fake.calls[0]).toMatchObject({
      routingKey: "import.failed",
      payload: {
        event: "import.failed",
        recipeId: jobId,
        status: "failed",
        recipeUrl: null,
        errorCode: "RECIPE_NOT_FOUND",
        errorMessage: "לא נמצא מתכון",
      },
    });
  });

  it("never publishes for a non-bot channel even if an event row exists", async () => {
    const userId = await createUser();
    const jobId = await createJob(userId, { inputChannel: "WEBSITE" });
    await enqueueBotImportEvent(jobId);
    const fake = fakePublisher();

    const stats = await dispatchBotImportEvent(jobId, {
      publish: fake.publish,
      now: new Date("2027-01-01T10:00:00Z"),
    });

    expect(stats).toMatchObject({ attempted: 0, published: 0 });
    expect(fake.calls).toHaveLength(0);
    expect((await prisma.botImportEvent.findUniqueOrThrow({ where: { jobId } })).status).toBe(
      "PENDING",
    );
  });

  it("retries with backoff and publishes once the broker is reachable", async () => {
    const userId = await createUser();
    const jobId = await createJob(userId);
    await enqueueBotImportEvent(jobId);
    const fake = fakePublisher((_call, attempt) => {
      if (attempt === 1) throw new Error("broker down");
    });

    const firstNow = new Date("2027-01-01T10:00:00Z");
    const first = await dispatchBotImportEvent(jobId, { publish: fake.publish, now: firstNow });
    expect(first).toMatchObject({ attempted: 1, published: 0, retrying: 1, failed: 0 });

    const pending = await prisma.botImportEvent.findUniqueOrThrow({ where: { jobId } });
    expect(pending).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(pending.nextAttemptAt.toISOString()).toBe("2027-01-01T10:00:30.000Z");

    const tooEarly = await dispatchBotImportEvent(jobId, {
      publish: fake.publish,
      now: new Date("2027-01-01T10:00:10Z"),
    });
    expect(tooEarly).toMatchObject({ attempted: 0, published: 0 });
    expect(fake.calls).toHaveLength(1);

    const later = await processPendingBotImportEvents({
      publish: fake.publish,
      now: new Date("2027-01-01T10:00:31Z"),
    });
    expect(later).toMatchObject({ attempted: 1, published: 1 });

    const event = await prisma.botImportEvent.findUniqueOrThrow({ where: { jobId } });
    expect(event).toMatchObject({ status: "PUBLISHED", attempts: 2 });
  });

  it("marks the event FAILED after the maximum number of attempts", async () => {
    const userId = await createUser();
    const jobId = await createJob(userId);
    await enqueueBotImportEvent(jobId);
    const fake = fakePublisher(() => {
      throw new Error("nope");
    });

    const first = await dispatchBotImportEvent(jobId, {
      publish: fake.publish,
      now: new Date("2027-01-01T10:00:00Z"),
      maxAttempts: 2,
    });
    expect(first).toMatchObject({ retrying: 1, failed: 0 });

    const second = await dispatchBotImportEvent(jobId, {
      publish: fake.publish,
      now: new Date("2027-01-01T10:01:00Z"),
      maxAttempts: 2,
    });
    expect(second).toMatchObject({ retrying: 0, failed: 1 });

    expect(await prisma.botImportEvent.findUniqueOrThrow({ where: { jobId } })).toMatchObject({
      status: "FAILED",
      attempts: 2,
    });
  });

  it("builds a payload with a configurable base URL", () => {
    const built = buildBotImportEventPayload(
      {
        id: "job-1",
        ownerId: "owner-1",
        submittedUrl: "https://facebook.com/reel/1",
        inputChannel: "BOT",
        status: "COMPLETED",
        recipeId: "recipe-1",
        errorCode: null,
        errorMessage: null,
        completedAt: null,
      },
      "https://site.example",
    );
    expect(built.routingKey).toBe("import.completed");
    expect(built.payload.recipeUrl).toBe("https://site.example/recipes/recipe-1");
    expect(built.payload.finishedAt).toBeNull();
  });
});

describe("pipeline integration", () => {
  it("creates the recipe with the pre-allocated import id and publishes the bot event", async () => {
    const userId = await createUser();
    const submitted = await submitImport({
      ownerId: userId,
      url: "https://example.com/orange-cake",
      inputChannel: "BOT",
    });
    if (!submitted.ok) throw new Error(submitted.message);
    const fake = fakePublisher();

    await processImportJob(
      submitted.jobId,
      {},
      { fetchImpl: htmlFetcher(RECIPE_HTML), botEventPublisher: fake.publish },
    );

    const recipe = await prisma.recipe.findUnique({ where: { id: submitted.jobId } });
    expect(recipe?.title).toBe("עוגת תפוזים");

    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({
      routingKey: "import.completed",
      messageId: submitted.jobId,
      payload: {
        recipeId: submitted.jobId,
        recipeUrl: `${APP_BASE_URL}/recipes/${submitted.jobId}`,
      },
    });
    expect(await prisma.botImportEvent.findUniqueOrThrow({ where: { jobId: submitted.jobId } })).toMatchObject({
      status: "PUBLISHED",
    });
  });

  it("does not publish events for website imports", async () => {
    const userId = await createUser();
    const submitted = await submitImport({
      ownerId: userId,
      url: "https://example.com/orange-cake",
      inputChannel: "WEBSITE",
    });
    if (!submitted.ok) throw new Error(submitted.message);
    const fake = fakePublisher();

    await processImportJob(
      submitted.jobId,
      {},
      { fetchImpl: htmlFetcher(RECIPE_HTML), botEventPublisher: fake.publish },
    );

    expect(fake.calls).toHaveLength(0);
    expect(await prisma.botImportEvent.count({ where: { jobId: submitted.jobId } })).toBe(0);
  });
});
