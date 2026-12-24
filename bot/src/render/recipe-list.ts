import type { RecipeSummaryDto } from "@/server/recipes/service";

import type { BotMessages } from "../i18n/types";

export type RecipeChoicesContext = {
  messages: BotMessages;
  appBaseUrl: string;
  query: string;
  /** Total matches before the list was capped to fit one Telegram message. */
  totalMatches: number;
};

/**
 * Numbered choice list for a name lookup. Each entry keeps both links the bot is expected to
 * show: the recipe page on Savora and the original source URL.
 */
export function formatRecipeChoices(
  recipes: RecipeSummaryDto[],
  context: RecipeChoicesContext,
): string {
  const m = context.messages;
  const lines: string[] = [m.recipeChoicesHeading(context.query, context.totalMatches), ""];

  recipes.forEach((recipe, index) => {
    lines.push(`${index + 1}. ${recipe.title}`);
    lines.push(`${m.siteLinkLabel} ${recipeUrl(context.appBaseUrl, recipe.id)}`);
    if (recipe.sourceUrl) {
      lines.push(`${m.sourceLabel} ${recipe.sourceUrl}`);
    }
  });

  lines.push("", m.recipeChoicesHint);
  if (recipes.length < context.totalMatches) {
    lines.push(m.recipeChoicesTruncated(recipes.length, context.totalMatches));
  }

  return lines.join("\n");
}

export function recipeUrl(appBaseUrl: string, recipeId: string): string {
  return `${appBaseUrl.replace(/\/+$/, "")}/recipes/${recipeId}`;
}
