import { addRecipeToCurrentShoppingListForBot } from "@/server/bot-api/service";
import type { LinkedBotChatDto } from "@/server/bot/links";
import {
  addCookingAttempt,
  findRecipesByTitle,
  getRecipe,
  normalizeRecipeTitle,
  trashRecipe,
  type RecipeDetailDto,
  type RecipeSummaryDto,
} from "@/server/recipes/service";

import type { BotSettings } from "../../config";
import type { CallbackContext } from "../../core/callbacks";
import { clearBotSession, getBotSession, setBotSession } from "../../core/session";
import type { BotChannel, InlineKeyboardButton } from "../../core/types";
import { MAX_COMMAND_ARGS_LENGTH } from "../../core/validation";
import type { BotMessages } from "../../i18n/types";
import { formatRecipeMessage, RECIPE_MESSAGE_MAX_LENGTH } from "../../render/recipe";
import { formatRecipeChoices, recipeUrl } from "../../render/recipe-list";
import { appUrl, homeButton } from "../menu";

export type RecipeLookupAction = "view" | "done" | "remove" | "shopping";

export type RecipeFlowContext = {
  config: BotSettings;
  messages: BotMessages;
  channel: BotChannel;
  now: Date;
  log: (message: string, error?: unknown) => void;
};

type RecipeChoice = {
  id: string;
  title: string;
};

type PendingRecipeSelection = {
  kind: "recipe-selection";
  action: RecipeLookupAction;
  query: string;
  choices: RecipeChoice[];
};

/** How long a numbered choice list stays selectable before the user must search again. */
export const RECIPE_SELECTION_TTL_MS = 10 * 60 * 1000;
const MAX_RECIPE_CHOICES = 10;

/**
 * `/recipe`, `/done` and `/remove` all start here. A single match runs the action immediately;
 * duplicate or partial matches become a numbered prompt stored in `BotSession`.
 */
export async function startRecipeLookup(
  context: RecipeFlowContext,
  chat: LinkedBotChatDto,
  action: RecipeLookupAction,
  name: string,
): Promise<void> {
  const query = name.trim();
  await clearPendingRecipeSelection(chat.id);

  if (query === "" || query.length > MAX_COMMAND_ARGS_LENGTH) {
    await context.channel.sendMessage(chat.externalChatId, {
      text: usageFor(context.messages, action),
    });
    return;
  }

  const matches = await findRecipesByTitle(chat.ownerId, query);
  if (matches.length === 0) {
    await context.channel.sendMessage(chat.externalChatId, {
      text: context.messages.recipeNotFound(query),
    });
    return;
  }

  if (matches.length === 1) {
    await executeRecipeAction(context, chat, action, matches[0].id);
    return;
  }

  const shown = fitChoicesToMessage(matches, context, query);
  const selection: PendingRecipeSelection = {
    kind: "recipe-selection",
    action,
    query,
    choices: shown.map(({ id, title }) => ({ id, title })),
  };
  await setBotSession(chat.id, selection, {
    expiresAt: new Date(context.now.getTime() + RECIPE_SELECTION_TTL_MS),
  });
  await context.channel.sendMessage(chat.externalChatId, {
    text: formatRecipeChoices(shown, {
      messages: context.messages,
      appBaseUrl: context.config.appBaseUrl,
      query,
      totalMatches: matches.length,
    }),
    inlineKeyboard: buildChoicesKeyboard(shown, action, context.messages),
  });
}

/**
 * Handles a plain message while a choice list is pending. A valid number or full recipe name
 * runs the stored action and clears the session; invalid input keeps the prompt active.
 */
export async function handleRecipeSelectionReply(
  context: RecipeFlowContext,
  chat: LinkedBotChatDto,
  text: string,
): Promise<boolean> {
  const session = await getBotSession<PendingRecipeSelection>(chat.id, context.now);
  if (!session || session.kind !== "recipe-selection") return false;

  if (text.length > MAX_COMMAND_ARGS_LENGTH) {
    await context.channel.sendMessage(chat.externalChatId, {
      text: context.messages.recipeSelectionInvalid,
    });
    return true;
  }

  const resolution = resolveChoice(text, session.choices);
  if (resolution.kind === "invalid") {
    await context.channel.sendMessage(chat.externalChatId, {
      text: context.messages.recipeSelectionInvalid,
    });
    return true;
  }
  if (resolution.kind === "ambiguous") {
    await context.channel.sendMessage(chat.externalChatId, {
      text: context.messages.recipeSelectionAmbiguous,
    });
    return true;
  }

  await clearBotSession(chat.id);
  await executeRecipeAction(context, chat, session.action, resolution.choice.id);
  return true;
}

/** Clears only a recipe selection; other future session kinds are left untouched. */
export async function clearPendingRecipeSelection(chatId: string): Promise<void> {
  const session = await getBotSession<{ kind?: string }>(chatId);
  if (session?.kind === "recipe-selection") {
    await clearBotSession(chatId);
  }
}

export async function executeRecipeAction(
  context: RecipeFlowContext,
  chat: LinkedBotChatDto,
  action: RecipeLookupAction,
  recipeId: string,
): Promise<boolean> {
  const recipe = await getRecipe(chat.ownerId, recipeId);
  if (!recipe || recipe.deletedAt) {
    await sendUnavailable(context, chat);
    return false;
  }

  switch (action) {
    case "view":
      await sendRecipe(context, chat, recipe);
      return true;

    case "done":
      // "Done" means the user cooked it: record a successful cooking attempt, matching the
      // website's cook flow without asking for an optional rating/notes.
      try {
        await addCookingAttempt(
          chat.ownerId,
          recipe.id,
          { outcome: "SUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
          context.now,
        );
      } catch (error) {
        if (error instanceof Error && error.message === "RECIPE_NOT_FOUND") {
          await sendUnavailable(context, chat);
          return false;
        }
        throw error;
      }
      await context.channel.sendMessage(chat.externalChatId, {
        text: context.messages.recipeDone(
          recipe.title,
          recipeUrl(context.config.appBaseUrl, recipe.id),
        ),
        inlineKeyboard: [
          [
            {
              text: context.messages.recipeButtonSite,
              url: recipeUrl(context.config.appBaseUrl, recipe.id),
            },
            homeButton(context.messages),
          ],
        ],
      });
      return true;

    case "shopping": {
      // Adds the recipe's ingredients to the owner's most recently changed list, creating the
      // list on demand with the default date-based name (same rules as the bot API endpoint).
      const result = await addRecipeToCurrentShoppingListForBot(chat.ownerId, recipe.id);
      if (!result) {
        await sendUnavailable(context, chat);
        return false;
      }

      if (!result.list) {
        await context.channel.sendMessage(chat.externalChatId, {
          text: context.messages.recipeShoppingEmpty(recipe.title),
        });
        return true;
      }

      const text =
        result.added > 0
          ? result.createdList
            ? context.messages.recipeShoppingCreated(recipe.title, result.list.name, result.added)
            : context.messages.recipeShoppingAdded(recipe.title, result.list.name, result.added)
          : context.messages.recipeShoppingAlready(recipe.title, result.list.name);

      await context.channel.sendMessage(chat.externalChatId, {
        text,
        inlineKeyboard: [
          [
            {
              text: context.messages.recipeButtonShoppingList,
              url: appUrl(context.config.appBaseUrl, `/shopping-list/${result.list.id}`),
            },
            homeButton(context.messages),
          ],
        ],
      });
      return true;
    }

    case "remove": {
      const removed = await trashRecipe(chat.ownerId, recipe.id);
      if (!removed) {
        await sendUnavailable(context, chat);
        return false;
      }
      await context.channel.sendMessage(chat.externalChatId, {
        text: context.messages.recipeRemoved(
          recipe.title,
          recipeUrl(context.config.appBaseUrl, recipe.id),
        ),
        inlineKeyboard: [
          [
            {
              text: context.messages.menuTrash,
              url: appUrl(context.config.appBaseUrl, "/trash"),
            },
            homeButton(context.messages),
          ],
        ],
      });
      return true;
    }
  }
}

/** Inline-button handler for the actions attached to a fetched recipe. */
export async function handleRecipeCallback(context: CallbackContext): Promise<void> {
  const parsed = parseRecipeCallbackData(context.event.data);
  if (!parsed) {
    await context.channel.answerCallback(context.event.callbackId, context.messages.unknownAction);
    return;
  }

  await clearPendingRecipeSelection(context.chat.id);
  const succeeded = await executeRecipeAction(
    {
      config: context.config,
      messages: context.messages,
      channel: context.channel,
      now: context.now,
      log: context.log,
    },
    context.chat,
    parsed.action,
    parsed.recipeId,
  );

  await context.channel.answerCallback(
    context.event.callbackId,
    succeeded ? undefined : context.messages.recipeUnavailable,
  );
}

export function parseRecipeCallbackData(
  data: string,
): { action: RecipeLookupAction; recipeId: string } | null {
  const parts = data.split(":");
  if (parts.length < 3 || parts[0] !== "recipe") return null;

  const action = parts[1];
  if (
    action !== "view" &&
    action !== "done" &&
    action !== "remove" &&
    action !== "shopping"
  ) {
    return null;
  }

  const recipeId = parts.slice(2).join(":");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(recipeId)) return null;
  return { action, recipeId };
}

async function sendRecipe(
  context: RecipeFlowContext,
  chat: LinkedBotChatDto,
  recipe: RecipeDetailDto,
): Promise<void> {
  const link = recipeUrl(context.config.appBaseUrl, recipe.id);
  const text = formatRecipeMessage(recipe, {
    messages: context.messages,
    sourceUrl: recipe.sourceUrl,
    recipeUrl: link,
  });

  await context.channel.sendMessage(chat.externalChatId, {
    text,
    inlineKeyboard: buildRecipeKeyboard(recipe, link, context.messages),
  });
}

function buildRecipeKeyboard(
  recipe: RecipeDetailDto,
  recipeLink: string,
  messages: BotMessages,
): InlineKeyboardButton[][] {
  const linksRow: InlineKeyboardButton[] = [
    { text: messages.recipeButtonSite, url: recipeLink },
  ];
  if (recipe.sourceUrl) {
    linksRow.push({ text: messages.recipeButtonSource, url: recipe.sourceUrl });
  }

  return [
    linksRow,
    [
      { text: messages.recipeButtonDone, callbackData: `recipe:done:${recipe.id}` },
      { text: messages.recipeButtonRemove, callbackData: `recipe:remove:${recipe.id}` },
    ],
    [{ text: messages.recipeButtonShopping, callbackData: `recipe:shopping:${recipe.id}` }],
    [
      { text: messages.menuSearch, callbackData: "menu:search" },
      homeButton(messages),
    ],
  ];
}

function buildChoicesKeyboard(
  recipes: RecipeSummaryDto[],
  action: RecipeLookupAction,
  messages: BotMessages,
): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = recipes.map((recipe, index) => [
    {
      text: `${index + 1}. ${truncateButtonLabel(recipe.title)}`,
      callbackData: `recipe:${action}:${recipe.id}`,
    },
  ]);
  rows.push([homeButton(messages)]);
  return rows;
}

function truncateButtonLabel(value: string, maxLength: number = 40): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed.length <= maxLength ? trimmed : `${trimmed.slice(0, maxLength - 1)}…`;
}

async function sendUnavailable(
  context: RecipeFlowContext,
  chat: LinkedBotChatDto,
): Promise<void> {
  await context.channel.sendMessage(chat.externalChatId, {
    text: context.messages.recipeUnavailable,
  });
}

type ChoiceResolution =
  | { kind: "ok"; choice: RecipeChoice }
  | { kind: "ambiguous" }
  | { kind: "invalid" };

function resolveChoice(text: string, choices: RecipeChoice[]): ChoiceResolution {
  const trimmed = text.trim();

  // A one-based list number, optionally followed by "." or ")".
  const numberMatch = trimmed.match(/^(\d+)[.)]?$/);
  if (numberMatch) {
    const index = Number(numberMatch[1]);
    const choice = Number.isSafeInteger(index) ? choices[index - 1] : undefined;
    return choice ? { kind: "ok", choice } : { kind: "invalid" };
  }

  const normalized = normalizeRecipeTitle(trimmed);
  const matches = choices.filter(
    (choice) => normalizeRecipeTitle(choice.title) === normalized,
  );
  if (matches.length === 1) return { kind: "ok", choice: matches[0] };
  if (matches.length > 1) return { kind: "ambiguous" };
  return { kind: "invalid" };
}

/** Keeps the numbered list inside one Telegram message, dropping whole entries if needed. */
function fitChoicesToMessage(
  matches: RecipeSummaryDto[],
  context: RecipeFlowContext,
  query: string,
): RecipeSummaryDto[] {
  const shown = matches.slice(0, MAX_RECIPE_CHOICES);
  while (shown.length > 1) {
    const text = formatRecipeChoices(shown, {
      messages: context.messages,
      appBaseUrl: context.config.appBaseUrl,
      query,
      totalMatches: matches.length,
    });
    if (text.length <= RECIPE_MESSAGE_MAX_LENGTH) break;
    shown.pop();
  }
  return shown;
}

function usageFor(messages: BotMessages, action: RecipeLookupAction): string {
  switch (action) {
    case "done":
      return messages.recipeDoneUsage;
    case "remove":
      return messages.recipeRemoveUsage;
    case "shopping":
      return messages.recipeShoppingUsage;
    default:
      return messages.recipeUsage;
  }
}
