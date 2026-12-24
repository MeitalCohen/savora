import type { BotSettings } from "../config";
import type { CallbackContext } from "../core/callbacks";
import type { BotChannel, InlineKeyboardButton } from "../core/types";
import { buildConnectUrl } from "../i18n";
import type { BotMessages } from "../i18n/types";

export type MainMenuContext = {
  channel: BotChannel;
  chatId: string;
  messages: BotMessages;
  config: BotSettings;
};

/** Shared "back to the menu" control used by recipe lists, recipe details, and prompts. */
export function homeButton(messages: BotMessages): InlineKeyboardButton {
  return { text: messages.menuHome, callbackData: "menu:help" };
}

export function buildMainMenuKeyboard(
  messages: BotMessages,
  appBaseUrl: string,
  channelName: string,
): InlineKeyboardButton[][] {
  return [
    [
      { text: messages.menuImport, callbackData: "menu:import" },
      { text: messages.menuSearch, callbackData: "menu:search" },
    ],
    [
      { text: messages.menuDone, callbackData: "menu:done" },
      { text: messages.menuRemove, callbackData: "menu:remove" },
    ],
    [
      { text: messages.menuLibrary, url: appUrl(appBaseUrl, "/") },
      { text: messages.menuTrash, url: appUrl(appBaseUrl, "/trash") },
    ],
    [
      { text: messages.menuConnect, url: buildConnectUrl(appBaseUrl, channelName) },
    ],
  ];
}

export function appUrl(appBaseUrl: string, path: string): string {
  const base = appBaseUrl.replace(/\/+$/, "");
  return path === "/" ? `${base}/` : `${base}${path}`;
}

export async function sendMainMenu(context: MainMenuContext): Promise<void> {
  await context.channel.sendMessage(context.chatId, {
    text: context.messages.help,
    inlineKeyboard: buildMainMenuKeyboard(
      context.messages,
      context.config.appBaseUrl,
      context.channel.name,
    ),
  });
}

/** Prompt sent after `/import` or the Import button; the next URL message starts the import. */
export async function sendImportPrompt(context: MainMenuContext): Promise<void> {
  await context.channel.sendMessage(context.chatId, {
    text: context.messages.importPrompt,
    inlineKeyboard: [[homeButton(context.messages)]],
  });
}

/**
 * Navigation callbacks from the main menu and the "main menu" button on other messages.
 * Search/done/remove explain the exact command to type; help re-sends the menu.
 */
export async function handleMenuCallback(context: CallbackContext): Promise<void> {
  const action = context.event.data.split(":")[1] ?? "";

  switch (action) {
    case "help":
      await context.channel.answerCallback(context.event.callbackId);
      await sendMainMenu({
        channel: context.channel,
        chatId: context.event.chatId,
        messages: context.messages,
        config: context.config,
      });
      return;

    case "import":
      await context.channel.answerCallback(context.event.callbackId);
      await sendImportPrompt({
        channel: context.channel,
        chatId: context.event.chatId,
        messages: context.messages,
        config: context.config,
      });
      return;

    case "search":
      await sendUsage(context, context.messages.recipeUsage);
      return;

    case "done":
      await sendUsage(context, context.messages.recipeDoneUsage);
      return;

    case "remove":
      await sendUsage(context, context.messages.recipeRemoveUsage);
      return;

    default:
      await context.channel.answerCallback(context.event.callbackId, context.messages.unknownAction);
  }
}

async function sendUsage(context: CallbackContext, text: string): Promise<void> {
  await context.channel.answerCallback(context.event.callbackId);
  await context.channel.sendMessage(context.event.chatId, {
    text,
    inlineKeyboard: [[homeButton(context.messages)]],
  });
}
