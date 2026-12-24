import type { InputChannel } from "@/generated/prisma/enums";
import { prisma } from "@/server/db";
import { processImportJob } from "@/server/import/pipeline";
import { submitImport } from "@/server/import/service";
import type { LinkedBotChatDto } from "@/server/bot/links";

import type { BotSettings } from "../../config";
import { createSingleChannelRegistry } from "../../core/channel-registry";
import type { BotChannel } from "../../core/types";
import type { BotMessages } from "../../i18n/types";

import { deliverImportRequest } from "./notifications";

export type ImportFlowContext = {
  config: BotSettings;
  messages: BotMessages;
  channel: BotChannel;
  log: (message: string, error?: unknown) => void;
  now?: () => Date;
};

/**
 * Submits a URL through the same `submitImport` seam the website uses, records a durable
 * notification request for the chat, replies with a short acknowledgement, and runs the pipeline
 * in the background. The periodic reconciler covers a crash between submission and delivery.
 */
export async function startImportForChat(
  context: ImportFlowContext,
  chat: LinkedBotChatDto,
  url: string,
): Promise<void> {
  const submitted = await submitImport({
    ownerId: chat.ownerId,
    url,
    inputChannel: channelToInputChannel(context.channel.name),
  });

  if (!submitted.ok) {
    const text =
      context.messages.importErrors[submitted.code] ?? context.messages.importErrors.UNKNOWN;
    await context.channel.sendMessage(chat.externalChatId, { text });
    return;
  }

  const request = await prisma.botImportRequest.create({
    data: { chatId: chat.id, jobId: submitted.jobId },
    select: { id: true },
  });

  try {
    await context.channel.sendMessage(chat.externalChatId, { text: context.messages.importing });
  } catch (error) {
    // The import is already submitted; a failed acknowledgement must not stop the result message.
    context.log(`[bot] could not send importing acknowledgement to chat ${chat.externalChatId}`, error);
  }

  void processAndNotify(submitted.jobId, request.id, chat.externalChatId, context);
}

async function processAndNotify(
  jobId: string,
  requestId: string,
  chatId: string,
  context: ImportFlowContext,
): Promise<void> {
  const jobUrl = `${context.config.appBaseUrl}/import/${jobId}`;

  try {
    await processImportJob(jobId);
  } catch (error) {
    context.log(`[bot] import job ${jobId} failed outside the pipeline handler`, error);
    await trySend(context, chatId, context.messages.importProcessingError(jobUrl));
  }

  try {
    await deliverImportRequest(requestId, {
      config: context.config,
      messages: context.messages,
      channels: createSingleChannelRegistry(context.channel),
      log: context.log,
      now: context.now,
    });
  } catch (error) {
    context.log(`[bot] could not deliver import result for job ${jobId}`, error);
    await trySend(context, chatId, context.messages.importResultError(jobUrl));
  }
}

async function trySend(
  context: ImportFlowContext,
  chatId: string,
  text: string,
): Promise<void> {
  try {
    await context.channel.sendMessage(chatId, { text });
  } catch (error) {
    context.log(`[bot] could not send an error update to chat ${chatId}`, error);
  }
}

function channelToInputChannel(channelName: string): InputChannel {
  if (channelName === "telegram") return "TELEGRAM";
  if (channelName === "whatsapp") return "OTHER";
  return "OTHER";
}
