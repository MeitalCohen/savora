import type { BotImportRequestStatus } from "@/generated/prisma/enums";
import { prisma } from "@/server/db";
import { getRecipe } from "@/server/recipes/service";

import type { BotSettings } from "../../config";
import type { ChannelRegistry } from "../../core/channel-registry";
import type { BotMessages } from "../../i18n/types";
import { formatImportFailure } from "../../render/import-failure";
import { formatRecipeMessage } from "../../render/recipe";

const TERMINAL_JOB_STATUSES = new Set(["COMPLETED", "FAILED", "BLOCKED"]);

export type NotificationContext = {
  config: BotSettings;
  messages: BotMessages;
  /** Channels served by this process; each request is routed by `BotChat.channel`. */
  channels: ChannelRegistry;
  log: (message: string, error?: unknown) => void;
  now?: () => Date;
  maxAttempts?: number;
};

/**
 * On startup, any request left in SENDING for a channel this process serves was interrupted
 * mid-send. Returning it to PENDING makes delivery resumable; at-least-once is acceptable here.
 * Requests belonging to channels served by another process are left untouched so two channel
 * processes cannot interfere with each other's in-flight sends.
 */
export async function resetInterruptedNotifications(channels: ChannelRegistry): Promise<number> {
  const names = channels.names();
  if (names.length === 0) return 0;

  const result = await prisma.botImportRequest.updateMany({
    where: { status: "SENDING", chat: { channel: { in: names } } },
    data: { status: "PENDING" },
  });
  return result.count;
}

/**
 * Finds chats whose import job has finished but whose result has not been delivered yet. Covers
 * worker-completed jobs, a bot restart, and failed network sends. Safe to call repeatedly.
 * Only requests for channels served by this process are considered.
 */
export async function reconcilePendingImportRequests(
  context: NotificationContext,
  limit: number = 25,
): Promise<number> {
  const names = context.channels.names();
  if (names.length === 0) return 0;

  const pending = await prisma.botImportRequest.findMany({
    where: {
      status: "PENDING",
      chat: { channel: { in: names } },
      job: { status: { in: ["COMPLETED", "FAILED", "BLOCKED"] } },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });

  let delivered = 0;
  for (const row of pending) {
    try {
      const sent = await deliverImportRequest(row.id, context);
      if (sent) delivered += 1;
    } catch (error) {
      context.log(`[bot] pending notification ${row.id} failed`, error);
    }
  }

  return delivered;
}

/**
 * Claims one pending request and sends its terminal result once. The atomic PENDING -> SENDING
 * transition prevents the background path and the reconciler from double-sending.
 * Returns true when a message was sent.
 */
export async function deliverImportRequest(
  requestId: string,
  context: NotificationContext,
): Promise<boolean> {
  const claimed = await prisma.botImportRequest.updateMany({
    where: { id: requestId, status: "PENDING" },
    data: { status: "SENDING" },
  });
  if (claimed.count === 0) return false;

  const request = await prisma.botImportRequest.findUnique({
    where: { id: requestId },
    include: {
      chat: { include: { owner: { select: { disabledAt: true } } } },
      job: true,
    },
  });
  if (!request) return false;

  if (!TERMINAL_JOB_STATUSES.has(request.job.status)) {
    await setStatus(requestId, "PENDING");
    return false;
  }

  let text: string | null;
  try {
    text = await buildResultMessage(request, context);
  } catch (error) {
    context.log(`[bot] could not build import result for request ${requestId}`, error);
    text = context.messages.importResultError(
      `${context.config.appBaseUrl}/import/${request.job.id}`,
    );
  }

  if (text === null) {
    await setStatus(requestId, "FAILED", {
      lastError: "Chat is not linked to an active owner",
    });
    return false;
  }

  const channel = context.channels.get(request.chat.channel);
  if (!channel) {
    await recordDeliveryFailure(
      requestId,
      request.attempts,
      new Error(`Channel "${request.chat.channel}" is not served by this bot process`),
      context,
    );
    return false;
  }

  try {
    await channel.sendMessage(request.chat.externalChatId, { text });
  } catch (error) {
    await recordDeliveryFailure(requestId, request.attempts, error, context);
    return false;
  }

  await prisma.botImportRequest.update({
    where: { id: requestId },
    data: {
      status: "SENT",
      notifiedAt: context.now ? context.now() : new Date(),
      lastError: null,
      attempts: { increment: 1 },
    },
  });
  return true;
}

async function buildResultMessage(
  request: {
    chat: { ownerId: string; owner: { disabledAt: Date | null } };
    job: {
      id: string;
      ownerId: string;
      submittedUrl: string;
      status: string;
      recipeId: string | null;
      errorCode: string | null;
    };
  },
  context: NotificationContext,
): Promise<string | null> {
  if (request.chat.ownerId !== request.job.ownerId || request.chat.owner.disabledAt !== null) {
    return null;
  }

  if (request.job.status === "COMPLETED" && request.job.recipeId) {
    const recipe = await getRecipe(request.chat.ownerId, request.job.recipeId);
    if (recipe) {
      return formatRecipeMessage(recipe, {
        messages: context.messages,
        sourceUrl: request.job.submittedUrl,
        recipeUrl: `${context.config.appBaseUrl}/recipes/${recipe.id}`,
      });
    }
  }

  return formatImportFailure({
    messages: context.messages,
    sourceUrl: request.job.submittedUrl,
    jobUrl: `${context.config.appBaseUrl}/import/${request.job.id}`,
    errorCode: request.job.status === "COMPLETED" ? null : request.job.errorCode,
  });
}

async function setStatus(
  requestId: string,
  status: BotImportRequestStatus,
  data: { lastError?: string } = {},
): Promise<void> {
  await prisma.botImportRequest.update({
    where: { id: requestId },
    data: { status, ...data },
  });
}

/** Counts a failed delivery attempt and puts the request back in PENDING until the cap. */
async function recordDeliveryFailure(
  requestId: string,
  attemptsBefore: number,
  error: unknown,
  context: NotificationContext,
): Promise<void> {
  const attempts = attemptsBefore + 1;
  const maxAttempts = context.maxAttempts ?? context.config.maxNotifyAttempts;
  await prisma.botImportRequest.update({
    where: { id: requestId },
    data: {
      status: attempts >= maxAttempts ? "FAILED" : "PENDING",
      attempts,
      lastError: error instanceof Error ? error.message : "Unknown send error",
    },
  });
  context.log(`[bot] delivery failed for request ${requestId} (attempt ${attempts})`, error);
}
