import { findBotChatByExternalId, type LinkedBotChatDto } from "@/server/bot/links";

import { getCommandHandler } from "../commands";
import type { BotSettings } from "../config";
import { sendUnlinkedMessage } from "../features/linking";
import { startImportForChat } from "../features/import/flow";
import { sendMainMenu } from "../features/menu";
import {
  clearPendingRecipeSelection,
  handleRecipeSelectionReply,
  type RecipeFlowContext,
} from "../features/recipes/flow";
import { buildConnectUrl } from "../i18n";
import type { BotMessages } from "../i18n/types";

import type { CallbackRegistry } from "./callbacks";
import { isCommandAddressedToBot, parseCommand } from "./commands";
import type { BotChannel, IncomingCallbackEvent, IncomingEvent } from "./types";
import { extractUrls } from "./urls";
import {
  MAX_COMMAND_ARGS_LENGTH,
  MAX_INCOMING_TEXT_LENGTH,
  isValidCallbackData,
  isValidCallbackId,
  sanitizePlainText,
} from "./validation";

export type BotRouter = {
  channel: BotChannel;
  config: BotSettings;
  messages: BotMessages;
  callbacks: CallbackRegistry;
  log: (message: string, error?: unknown) => void;
  now?: () => Date;
};

type ErrorContext = "generic" | "import" | "recipe" | "link" | "callback";

type RouteState = {
  errorContext: ErrorContext;
};

/**
 * Channel-neutral event routing:
 *   command -> command registry (unknown commands get an explicit message)
 *   one URL -> shared import service
 *   callback -> callback registry (button flows)
 *   non-text message -> localized "text only" hint in private chats
 *   anything else -> help / "link this chat first"
 *
 * Every failure while handling an event is caught here and turned into a localized, actionable
 * reply. Transport errors from Telegram itself are logged (there is no way to reply through a
 * channel that just failed).
 */
export async function handleIncomingEvent(
  event: IncomingEvent,
  router: BotRouter,
): Promise<void> {
  // A chat is the authorization unit: a private chat or a group/supergroup. Channel posts are
  // ignored. Once a chat is linked, everyone in it shares that owner's library.
  const isPrivate = event.chatType === "private";
  const isSupported =
    isPrivate || event.chatType === "group" || event.chatType === "supergroup";
  if (!isSupported) return;

  const now = router.now ? router.now() : new Date();
  const state: RouteState = {
    errorContext: event.type === "callback" ? "callback" : "generic",
  };

  try {
    await routeEvent(event, router, isPrivate, now, state);
  } catch (error) {
    await sendErrorResponse(event, router, error, state.errorContext);
  }
}

async function routeEvent(
  event: IncomingEvent,
  router: BotRouter,
  isPrivate: boolean,
  now: Date,
  state: RouteState,
): Promise<void> {
  if (event.type === "unsupported") {
    // Do not answer every photo/sticker in a busy group; private chats get a useful hint.
    if (!isPrivate) return;
    await router.channel.sendMessage(event.chatId, {
      text: router.messages.unsupportedMessage,
    });
    return;
  }

  if (event.type === "callback") {
    if (!isValidCallbackData(event.data) || !isValidCallbackId(event.callbackId)) {
      try {
        await router.channel.answerCallback(event.callbackId, router.messages.unknownAction);
      } catch (error) {
        router.log("[bot] could not answer invalid callback", error);
      }
      return;
    }

    const chat = await findBotChatByExternalId({
      channel: event.channel,
      externalChatId: event.chatId,
    });
    await handleCallback(event, chat, router, now);
    return;
  }

  if (event.text.length > MAX_INCOMING_TEXT_LENGTH) return;

  const text = sanitizePlainText(event.text);
  const command = parseCommand(text);
  if (command && !isCommandAddressedToBot(command.mention, router.config.botUsername)) {
    return;
  }
  const urls = extractUrls(text);

  if (command) {
    state.errorContext = commandErrorContext(command.name, command.args);
  } else if (urls.length === 1) {
    state.errorContext = "import";
  }

  const chat = await findBotChatByExternalId({
    channel: event.channel,
    externalChatId: event.chatId,
  });

  const recipeFlow: RecipeFlowContext = {
    config: router.config,
    messages: router.messages,
    channel: router.channel,
    now,
    log: router.log,
  };

  // With privacy mode off, Telegram delivers every group message to the bot. Only commands,
  // URLs, and replies to a pending recipe choice are actionable; drop ordinary group chatter.
  if (!isPrivate && !command && urls.length === 0) {
    state.errorContext = "recipe";
    if (chat && (await handleRecipeSelectionReply(recipeFlow, chat, text))) return;
    return;
  }

  if (command) {
    if (command.args.length > MAX_COMMAND_ARGS_LENGTH) {
      state.errorContext = "generic";
      await router.channel.sendMessage(event.chatId, {
        text: router.messages.commandTooLong,
      });
      return;
    }

    // A new command replaces any pending recipe choice. `/recipe` sets a fresh one itself.
    if (chat) await clearPendingRecipeSelection(chat.id);

    const handler = getCommandHandler(command.name);
    if (!handler) {
      state.errorContext = "generic";
      await router.channel.sendMessage(event.chatId, {
        text: router.messages.unknownCommand(command.name),
      });
      return;
    }

    await handler({
      event,
      args: command.args,
      chat,
      config: router.config,
      messages: router.messages,
      channel: router.channel,
      now,
      log: router.log,
    });
    return;
  }

  if (!chat) {
    state.errorContext = "generic";
    await sendUnlinkedMessage({
      channel: router.channel,
      chatId: event.chatId,
      messages: router.messages,
      config: router.config,
    });
    return;
  }

  if (urls.length > 0) {
    // Sending a URL starts a new import, so it should not be mistaken for a choice reply.
    await clearPendingRecipeSelection(chat.id);
  }

  if (urls.length === 1) {
    state.errorContext = "import";
    await startImportForChat(
      {
        config: router.config,
        messages: router.messages,
        channel: router.channel,
        log: router.log,
        now: router.now,
      },
      chat,
      urls[0],
    );
    return;
  }

  if (urls.length > 1) {
    state.errorContext = "generic";
    await router.channel.sendMessage(event.chatId, { text: router.messages.multipleUrls });
    return;
  }

  // Private text that is not a URL resolves a pending recipe selection, if there is one.
  state.errorContext = "recipe";
  if (await handleRecipeSelectionReply(recipeFlow, chat, text)) return;

  // With privacy mode off, Telegram delivers every group message to the bot. Ignore ordinary
  // conversation; only private chats get the help menu for non-link text.
  if (!isPrivate) return;

  state.errorContext = "generic";
  await sendMainMenu({
    channel: router.channel,
    chatId: event.chatId,
    messages: router.messages,
    config: router.config,
  });
}

async function handleCallback(
  event: IncomingCallbackEvent,
  chat: LinkedBotChatDto | null,
  router: BotRouter,
  now: Date,
): Promise<void> {
  if (!chat) {
    try {
      await router.channel.answerCallback(event.callbackId, router.messages.chatNotLinked);
    } catch (error) {
      router.log("[bot] could not answer callback from unlinked chat", error);
    }
    await sendUnlinkedMessage({
      channel: router.channel,
      chatId: event.chatId,
      messages: router.messages,
      config: router.config,
    });
    return;
  }

  await router.callbacks.dispatch({
    event,
    chat,
    config: router.config,
    messages: router.messages,
    channel: router.channel,
    now,
    log: router.log,
  });
}

async function sendErrorResponse(
  event: IncomingEvent,
  router: BotRouter,
  error: unknown,
  context: ErrorContext,
): Promise<void> {
  const isCallback = event.type === "callback";
  const what = isCallback ? `callback` : event.type;
  router.log(`[bot] ${what} handling failed`, error);

  // Ordinary group chatter is intentionally ignored; do not turn a transient failure into noise.
  if (event.type === "message" && event.chatType !== "private") {
    const text = sanitizePlainText(event.text);
    if (!parseCommand(text) && extractUrls(text).length === 0) return;
  }

  if (isCallback) {
    try {
      await router.channel.answerCallback(event.callbackId, router.messages.callbackError);
    } catch (answerError) {
      router.log("[bot] could not answer failed callback", answerError);
    }
  }

  try {
    await router.channel.sendMessage(event.chatId, {
      text: errorMessageFor(context, router),
    });
  } catch (sendError) {
    router.log(`[bot] could not send error response to chat ${event.chatId}`, sendError);
  }
}

function errorMessageFor(context: ErrorContext, router: BotRouter): string {
  switch (context) {
    case "import":
      return router.messages.importStartError;
    case "recipe":
      return router.messages.recipeActionError;
    case "link":
      return router.messages.linkingError(
        buildConnectUrl(router.config.appBaseUrl, router.channel.name),
      );
    case "callback":
      return router.messages.callbackError;
    default:
      return router.messages.genericError;
  }
}

function commandErrorContext(name: string, args: string): ErrorContext {
  if ((name === "start" || name === "link") && args !== "") return "link";
  if (name === "recipe" || name === "search") return "recipe";
  if (name === "done" || name === "remove" || name === "delete" || name === "shopping") {
    return "recipe";
  }
  return "generic";
}
