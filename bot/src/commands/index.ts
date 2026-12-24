import { buildConnectUrl } from "../i18n";
import { redeemCodeAndNotify, sendUnlinkedMessage } from "../features/linking";
import { sendImportPrompt, sendMainMenu } from "../features/menu";
import type { BotMessages } from "../i18n";
import {
  startRecipeLookup,
  type RecipeFlowContext,
  type RecipeLookupAction,
} from "../features/recipes/flow";

import type { CommandContext, CommandHandler } from "./types";

/**
 * Command registry. The recipe commands share one lookup flow: `/recipe` views a recipe,
 * `/done` records a successful cooking attempt, `/remove` moves it to the trash, and `/shopping`
 * adds its ingredients to the current shopping list. `/search` and `/delete` are friendly aliases.
 */
const handlers: Record<string, CommandHandler> = {
  start: handleStart,
  link: handleLink,
  help: handleHelp,
  import: handleImport,
  recipe: handleRecipe,
  search: handleRecipe,
  done: handleDone,
  remove: handleRemove,
  delete: handleRemove,
  shopping: handleShopping,
};

export function getCommandHandler(name: string): CommandHandler | null {
  return handlers[name] ?? null;
}

export const COMMAND_NAMES = Object.keys(handlers);

/**
 * Command list registered with Telegram's setMyCommands, so tapping `/` shows localized,
 * tappable commands instead of requiring users to type them.
 */
export function getBotCommandMenu(
  messages: BotMessages,
): Array<{ command: string; description: string }> {
  const descriptions = messages.commandDescriptions;

  return [
    { command: "start", description: descriptions.start },
    { command: "help", description: descriptions.help },
    { command: "import", description: descriptions.import },
    { command: "recipe", description: descriptions.recipe },
    { command: "shopping", description: descriptions.shopping },
    { command: "done", description: descriptions.done },
    { command: "remove", description: descriptions.remove },
    { command: "link", description: descriptions.link },
  ];
}

async function handleStart(context: CommandContext): Promise<void> {
  // Telegram deep links arrive as `/start <payload>`. In a group, the payload can also be typed
  // manually as `/start <code>` or `/link <code>`.
  if (context.args !== "") {
    await redeemLinkCommand(context, context.args);
    return;
  }

  await handleHelp(context);
}

async function handleLink(context: CommandContext): Promise<void> {
  if (context.args !== "") {
    await redeemLinkCommand(context, context.args);
    return;
  }

  if (context.chat) {
    await sendMainMenu({
      channel: context.channel,
      chatId: context.event.chatId,
      messages: context.messages,
      config: context.config,
    });
    return;
  }

  const connectUrl = buildConnectUrl(context.config.appBaseUrl, context.channel.name);
  await context.channel.sendMessage(context.event.chatId, {
    text: context.messages.linkMissingCode(connectUrl),
  });
}

async function handleImport(context: CommandContext): Promise<void> {
  if (!context.chat) {
    await sendUnlinkedMessage({
      channel: context.channel,
      chatId: context.event.chatId,
      messages: context.messages,
      config: context.config,
    });
    return;
  }

  await sendImportPrompt({
    channel: context.channel,
    chatId: context.event.chatId,
    messages: context.messages,
    config: context.config,
  });
}

async function handleRecipe(context: CommandContext): Promise<void> {
  await handleRecipeCommand(context, "view");
}

async function handleDone(context: CommandContext): Promise<void> {
  await handleRecipeCommand(context, "done");
}

async function handleRemove(context: CommandContext): Promise<void> {
  await handleRecipeCommand(context, "remove");
}

async function handleShopping(context: CommandContext): Promise<void> {
  await handleRecipeCommand(context, "shopping");
}

async function handleRecipeCommand(
  context: CommandContext,
  action: RecipeLookupAction,
): Promise<void> {
  if (!context.chat) {
    await sendUnlinkedMessage({
      channel: context.channel,
      chatId: context.event.chatId,
      messages: context.messages,
      config: context.config,
    });
    return;
  }

  await startRecipeLookup(recipeFlowContext(context), context.chat, action, context.args);
}

function recipeFlowContext(context: CommandContext): RecipeFlowContext {
  return {
    config: context.config,
    messages: context.messages,
    channel: context.channel,
    now: context.now,
    log: context.log,
  };
}

async function handleHelp(context: CommandContext): Promise<void> {
  if (context.chat) {
    await sendMainMenu({
      channel: context.channel,
      chatId: context.event.chatId,
      messages: context.messages,
      config: context.config,
    });
    return;
  }

  await sendUnlinkedMessage({
    channel: context.channel,
    chatId: context.event.chatId,
    messages: context.messages,
    config: context.config,
  });
}

async function redeemLinkCommand(context: CommandContext, code: string): Promise<void> {
  const chatTitle = context.event.chatTitle;
  await redeemCodeAndNotify({
    channel: context.channel,
    chatId: context.event.chatId,
    // The binding belongs to the chat, so a group is labeled by its title rather than by
    // whichever member happened to send the code.
    displayName: chatTitle ?? context.event.displayName,
    username: chatTitle ? null : context.event.username,
    code,
    messages: context.messages,
    config: context.config,
    now: context.now,
  });
}
