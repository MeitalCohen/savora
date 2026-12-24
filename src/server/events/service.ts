import { prisma } from "@/server/db";
import { isRabbitMqConfigured } from "./config";
import { getRabbitMqEventPublisher } from "./rabbitmq";

/**
 * Bot import events over RabbitMQ.
 *
 * Only imports submitted through the bot API (`InputChannel.BOT`) produce events. A durable
 * outbox row is created at submission, the pipeline publishes when the job reaches a terminal
 * status, and the worker retries failed publishes. RabbitMQ then fans the event out to every
 * queue bound to the durable topic exchange — subscriber registration lives in the broker, not in
 * this app.
 */

export const BOT_EVENT_MAX_ATTEMPTS = 5;
export const BOT_EVENT_RETRY_BASE_MS = 30_000;
export const BOT_EVENT_RETRY_MAX_MS = 60 * 60 * 1000;
export const BOT_EVENT_STALE_SENDING_MS = 120_000;
export const BOT_EVENT_SCHEMA_VERSION = 1;

export type BotImportEventName = "import.completed" | "import.failed";

export type BotImportEventPayload = {
  schemaVersion: number;
  event: BotImportEventName;
  recipeId: string;
  jobId: string;
  status: string;
  sourceUrl: string;
  ownerId: string;
  recipeUrl: string | null;
  jobUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  finishedAt: string | null;
};

export type BotImportEventPublishInput = {
  routingKey: BotImportEventName;
  messageId: string;
  payload: BotImportEventPayload;
  headers?: Record<string, unknown>;
};

export type BotImportEventPublisher = (input: BotImportEventPublishInput) => Promise<void>;

export type BotEventDispatchOptions = {
  /** Test/alternate transport injection; defaults to the RabbitMQ publisher. */
  publish?: BotImportEventPublisher;
  now?: Date;
  maxAttempts?: number;
};

export type BotEventDispatchStats = {
  attempted: number;
  published: number;
  retrying: number;
  failed: number;
  skipped: number;
};

type BotEventJob = {
  id: string;
  ownerId: string;
  submittedUrl: string;
  inputChannel: string;
  status: string;
  recipeId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  completedAt: Date | null;
};

const TERMINAL_JOB_STATUSES = new Set(["COMPLETED", "FAILED", "BLOCKED"]);

function emptyStats(): BotEventDispatchStats {
  return { attempted: 0, published: 0, retrying: 0, failed: 0, skipped: 0 };
}

function appBaseUrl(): string {
  return (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
}

/** Creates the outbox row for a bot import. Safe to call twice (keeps the existing row). */
export async function enqueueBotImportEvent(jobId: string): Promise<void> {
  await prisma.botImportEvent.upsert({
    where: { jobId },
    update: {},
    create: { jobId },
    select: { id: true },
  });
}

/** True when the import channel is eligible for public bot events. */
export function shouldPublishBotEvent(inputChannel: string): boolean {
  return inputChannel === "BOT";
}

export function buildBotImportEventPayload(
  job: BotEventJob,
  baseUrl: string = appBaseUrl(),
): { routingKey: BotImportEventName; payload: BotImportEventPayload } {
  const completed = job.status === "COMPLETED";
  const routingKey: BotImportEventName = completed ? "import.completed" : "import.failed";
  const recipeId = completed ? (job.recipeId ?? job.id) : job.id;

  return {
    routingKey,
    payload: {
      schemaVersion: BOT_EVENT_SCHEMA_VERSION,
      event: routingKey,
      recipeId,
      jobId: job.id,
      status: completed ? "completed" : job.status.toLowerCase(),
      sourceUrl: job.submittedUrl,
      ownerId: job.ownerId,
      recipeUrl: completed && baseUrl !== "" ? `${baseUrl}/recipes/${recipeId}` : null,
      jobUrl: baseUrl !== "" ? `${baseUrl}/import/${job.id}` : null,
      errorCode: completed ? null : job.errorCode,
      errorMessage: completed ? null : job.errorMessage,
      finishedAt: job.completedAt ? job.completedAt.toISOString() : null,
    },
  };
}

async function publishToRabbitMq(input: BotImportEventPublishInput): Promise<void> {
  const publisher = getRabbitMqEventPublisher();
  await publisher.publish({
    routingKey: input.routingKey,
    messageId: input.messageId,
    payload: input.payload,
    headers: input.headers,
  });
}

/**
 * Attempts to publish one job's event. Called right after the pipeline marks a BOT job terminal,
 * and by the worker loop for retries. Atomic PENDING -> SENDING claim prevents double publish by
 * concurrent callers; a crash after publish but before the status update is retried at-least-once.
 */
export async function dispatchBotImportEvent(
  jobId: string,
  options: BotEventDispatchOptions = {},
): Promise<BotEventDispatchStats> {
  const stats = emptyStats();
  const now = options.now ?? new Date();

  const event = await prisma.botImportEvent.findUnique({
    where: { jobId },
    select: { id: true, status: true, attempts: true, nextAttemptAt: true },
  });
  if (!event) return stats;
  if (event.status !== "PENDING" || event.nextAttemptAt > now) return stats;

  const job = await prisma.importJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      ownerId: true,
      submittedUrl: true,
      inputChannel: true,
      status: true,
      recipeId: true,
      errorCode: true,
      errorMessage: true,
      completedAt: true,
    },
  });
  if (!job || !TERMINAL_JOB_STATUSES.has(job.status)) return stats;
  // Only imports submitted through the bot API produce events.
  if (!shouldPublishBotEvent(job.inputChannel)) return stats;

  const claimed = await prisma.botImportEvent.updateMany({
    where: { id: event.id, status: "PENDING", nextAttemptAt: { lte: now } },
    data: { status: "SENDING", updatedAt: now },
  });
  if (claimed.count === 0) {
    stats.skipped += 1;
    return stats;
  }

  stats.attempted += 1;
  const { routingKey, payload } = buildBotImportEventPayload(job);
  const publish = options.publish ?? publishToRabbitMq;

  try {
    await publish({
      routingKey,
      messageId: job.id,
      payload,
      headers: { "x-savora-event": routingKey },
    });

    await prisma.botImportEvent.update({
      where: { id: event.id },
      data: {
        status: "PUBLISHED",
        attempts: { increment: 1 },
        publishedAt: now,
        lastError: null,
        updatedAt: now,
      },
    });
    stats.published += 1;
  } catch (error) {
    const attempts = event.attempts + 1;
    const maxAttempts = options.maxAttempts ?? BOT_EVENT_MAX_ATTEMPTS;
    const terminal = attempts >= maxAttempts;
    const backoff = Math.min(
      BOT_EVENT_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1),
      BOT_EVENT_RETRY_MAX_MS,
    );

    await prisma.botImportEvent.update({
      where: { id: event.id },
      data: {
        status: terminal ? "FAILED" : "PENDING",
        attempts,
        lastError: error instanceof Error ? error.message.slice(0, 1_000) : "Unknown error",
        nextAttemptAt: terminal ? event.nextAttemptAt : new Date(now.getTime() + backoff),
        updatedAt: now,
      },
    });

    if (terminal) stats.failed += 1;
    else stats.retrying += 1;

    console.error(
      `[events] publish for job ${jobId} failed (attempt ${attempts})`,
      error instanceof Error ? error.message : error,
    );
  }

  return stats;
}

/**
 * Worker-loop helper: recovers SENDING rows left by a crash, then publishes due outbox rows.
 * Returns early when RabbitMQ is not configured (no events should be produced in that case).
 */
export async function processPendingBotImportEvents(
  options: BotEventDispatchOptions & { limit?: number } = {},
): Promise<BotEventDispatchStats> {
  const totals = emptyStats();
  if (!options.publish && !isRabbitMqConfigured()) return totals;

  const now = options.now ?? new Date();

  await prisma.botImportEvent.updateMany({
    where: {
      status: "SENDING",
      updatedAt: { lt: new Date(now.getTime() - BOT_EVENT_STALE_SENDING_MS) },
    },
    data: { status: "PENDING" },
  });

  const due = await prisma.botImportEvent.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: now } },
    select: { jobId: true },
    orderBy: { nextAttemptAt: "asc" },
    take: options.limit ?? 25,
  });

  for (const { jobId } of due) {
    const stats = await dispatchBotImportEvent(jobId, options);
    totals.attempted += stats.attempted;
    totals.published += stats.published;
    totals.retrying += stats.retrying;
    totals.failed += stats.failed;
    totals.skipped += stats.skipped;
  }

  return totals;
}
