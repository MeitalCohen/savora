import { formatIngredientAmount } from "@/lib/quantity";
import type { RecipeDetailDto } from "@/server/recipes/service";

import type { BotMessages } from "../i18n/types";

/**
 * Success message for a completed import.
 *
 * Telegram caps a message at 4096 characters. The product rule for the bot is: ingredients and
 * both links (origin + site recipe page) always survive; the cooking instructions are the part
 * that gets shortened. The limit here is 4096 minus a safety margin for future markup.
 */
export const RECIPE_MESSAGE_MAX_LENGTH = 4000;

export type RecipeMessageContext = {
  messages: BotMessages;
  /** The URL the user originally sent (the origin), when the recipe has one. */
  sourceUrl: string | null;
  /** Public link to the imported recipe on the site. */
  recipeUrl: string;
};

export function formatRecipeMessage(
  recipe: RecipeDetailDto,
  context: RecipeMessageContext,
  maxLength: number = RECIPE_MESSAGE_MAX_LENGTH,
): string {
  const m = context.messages;
  const titleLine = `🍽 ${recipe.title}`;
  const description = recipe.description?.trim() ? recipe.description.trim() : null;
  const metaParts = buildMetaLine(recipe, m);
  const meta = metaParts ? `⏱ ${metaParts}` : null;
  const draftWarning =
    recipe.status === "DRAFT" || recipe.status === "NEEDS_REVIEW" ? m.draftWarning : null;

  const ingredientLines = recipe.ingredients.map((ingredient) => formatIngredient(ingredient, m));
  const ingredientsBlock = joinLines([
    m.ingredientsHeading,
    ...(ingredientLines.length > 0 ? ingredientLines : [m.noIngredients]),
  ]);
  const linksBlock = joinLines([
    context.sourceUrl ? `${m.sourceLabel} ${context.sourceUrl}` : null,
    `${m.siteLinkLabel} ${context.recipeUrl}`,
  ]);
  const notes = recipe.notes?.trim()
    ? joinLines([m.notesHeading, recipe.notes.trim()])
    : null;

  const stepLines = recipe.steps.map((step) => formatStep(step, m));

  const buildStepsBlock = (count: number): string => {
    if (stepLines.length === 0) return joinLines([m.stepsHeading, m.noSteps]);
    if (count === 0) return joinLines([m.stepsHeading, m.stepsTruncated]);

    const lines = stepLines.slice(0, count);
    if (count < stepLines.length) lines.push(m.stepsTruncated);
    return joinLines([m.stepsHeading, ...lines]);
  };

  const full = joinSections([
    titleLine,
    description,
    meta,
    draftWarning,
    ingredientsBlock,
    linksBlock,
    buildStepsBlock(stepLines.length),
    notes,
  ]);
  if (full.length <= maxLength) return full;

  // Too long: keep as much non-step content as possible, then fit whole steps into the remaining
  // room. Optional context is sacrificed from least to most important before any ingredient is.
  const variants: Array<{
    description: string | null;
    meta: string | null;
    draftWarning: string | null;
    notes: string | null;
  }> = [
    { description, meta, draftWarning, notes },
    { description, meta, draftWarning, notes: null },
    { description, meta: null, draftWarning, notes: null },
    { description: null, meta: null, draftWarning, notes: null },
    { description: null, meta: null, draftWarning: null, notes: null },
  ];

  for (const variant of variants) {
    const prefix = [
      titleLine,
      variant.description,
      variant.meta,
      variant.draftWarning,
      ingredientsBlock,
      linksBlock,
    ];

    for (let count = stepLines.length; count >= 0; count -= 1) {
      const candidate = joinSections([...prefix, buildStepsBlock(count), variant.notes]);
      if (candidate.length <= maxLength) return candidate;
    }
  }

  // Last resort: even title + all ingredients + links do not fit. Preserve the links and as many
  // ingredients as possible; the rest is available on the site.
  const stepsNote = stepLines.length > 0 ? m.stepsTruncated : null;
  const withStepsNote = (ingredientsBlockValue: string): string =>
    joinSections([titleLine, ingredientsBlockValue, linksBlock, stepsNote]);

  let best: string | null = null;
  for (let count = 0; count <= ingredientLines.length; count += 1) {
    const remaining = ingredientLines.length - count;
    const block = joinLines([
      m.ingredientsHeading,
      ...ingredientLines.slice(0, count),
      ...(remaining > 0 ? [m.ingredientsTruncated(remaining)] : []),
    ]);
    const candidate = withStepsNote(block);
    if (candidate.length <= maxLength) best = candidate;
  }
  if (best) return best;

  const withoutIngredientNotice = joinSections([titleLine, linksBlock, stepsNote]);
  if (withoutIngredientNotice.length <= maxLength) return withoutIngredientNotice;

  return joinSections([titleLine, linksBlock]).slice(0, maxLength);
}

function buildMetaLine(recipe: RecipeDetailDto, m: BotMessages): string | null {
  const parts: string[] = [];

  if (recipe.prepTimeMinutes !== null) {
    parts.push(`${m.prepTime}: ${recipe.prepTimeMinutes} ${m.minutes}`);
  }
  if (recipe.cookTimeMinutes !== null) {
    parts.push(`${m.cookTime}: ${recipe.cookTimeMinutes} ${m.minutes}`);
  }
  if (recipe.totalTimeMinutes !== null) {
    parts.push(`${m.totalTime}: ${recipe.totalTimeMinutes} ${m.minutes}`);
  }
  if (recipe.servings !== null || recipe.servingsText !== null) {
    parts.push(`${m.servings}: ${recipe.servingsText ?? recipe.servings ?? ""}`);
  }
  if (recipe.difficulty !== null) {
    parts.push(`${m.difficulty}: ${m.difficultyNames[recipe.difficulty]}`);
  }

  return parts.length > 0 ? parts.join(" · ") : null;
}

function formatIngredient(
  ingredient: RecipeDetailDto["ingredients"][number],
  m: BotMessages,
): string {
  const amount = formatIngredientAmount(
    ingredient.quantity,
    ingredient.originalQuantityText,
    ingredient.unit,
  );
  const main = [amount, ingredient.name].filter(Boolean).join(" ").trim();

  const extras: string[] = [];
  if (ingredient.isOptional) extras.push(m.optional);
  if (ingredient.notes) extras.push(ingredient.notes);
  if (ingredient.confidence === "LOW") extras.push(m.lowConfidence);

  return `• ${main}${extras.length > 0 ? ` (${extras.join(" · ")})` : ""}`;
}

function formatStep(step: RecipeDetailDto["steps"][number], m: BotMessages): string {
  const extras: string[] = [];

  if (step.durationMinutes !== null) extras.push(`${step.durationMinutes} ${m.minutes}`);
  if (step.temperatureValue !== null) {
    extras.push(
      `${step.temperatureValue}${step.temperatureUnit ? ` ${step.temperatureUnit}` : ""}`,
    );
  }
  if (step.notes) extras.push(step.notes);

  return `${step.position + 1}. ${step.text}${extras.length > 0 ? ` (${extras.join(" · ")})` : ""}`;
}

function joinLines(lines: Array<string | null | undefined>): string {
  return lines.filter((line): line is string => Boolean(line)).join("\n");
}

function joinSections(sections: Array<string | null | undefined>): string {
  return sections
    .map((section) => section?.trim())
    .filter((section): section is string => Boolean(section))
    .join("\n\n");
}
