import type { LinkedBotChatDto } from "@/server/bot/links";

import type { BotSettings } from "../config";
import type { BotMessages } from "../i18n/types";

import type { BotChannel, IncomingCallbackEvent } from "./types";
import { isValidCallbackData } from "./validation";

export type CallbackContext = {
  event: IncomingCallbackEvent;
  /** Linked owner for this chat; callbacks from unlinked chats are not dispatched. */
  chat: LinkedBotChatDto;
  config: BotSettings;
  messages: BotMessages;
  channel: BotChannel;
  now: Date;
  log: (message: string, error?: unknown) => void;
};

export type CallbackHandler = (context: CallbackContext) => Promise<void>;

/**
 * Routes inline-button callback data by prefix (`shopping:add`, `recipe:approve`, ...).
 *
 * Convention for future handlers: parse the rest of `event.data`, then call
 * `context.channel.answerCallback(...)` (Telegram shows a spinner until it is answered) and send
 * any follow-up message, possibly using `setBotSession` for a multi-step prompt.
 */
export class CallbackRegistry {
  private readonly handlers = new Map<string, CallbackHandler>();

  register(prefix: string, handler: CallbackHandler): this {
    this.handlers.set(prefix, handler);
    return this;
  }

  async dispatch(context: CallbackContext): Promise<boolean> {
    if (!isValidCallbackData(context.event.data)) {
      await safelyAnswer(context, context.messages.unknownAction);
      return false;
    }

    const prefix = callbackPrefix(context.event.data);
    const handler = this.handlers.get(prefix);

    if (!handler) {
      await safelyAnswer(context, context.messages.unknownAction);
      return false;
    }

    // Handler failures propagate to the router, which answers the callback and sends a durable
    // localized error message instead of only flashing a toast.
    await handler(context);
    return true;
  }
}

export function callbackPrefix(data: string): string {
  const index = data.indexOf(":");
  return index === -1 ? data : data.slice(0, index);
}

async function safelyAnswer(context: CallbackContext, text: string): Promise<void> {
  try {
    await context.channel.answerCallback(context.event.callbackId, text);
  } catch (error) {
    context.log("[bot] could not answer callback query", error);
  }
}
