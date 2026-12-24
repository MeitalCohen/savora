import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import type { RecipeDetailDto } from "@/server/recipes/service";

/**
 * Builds the "content only" recipe text used for copy / download / share.
 *
 * It is intentionally a plain, readable Hebrew text document (no HTML, no site link) that carries
 * everything a cook would want: ingredients, steps, recipe notes, and — importantly — every
 * cooking attempt's changes and notes from the history.
 */
export function buildRecipeExportText(recipe: RecipeDetailDto): string {
  const lines: string[] = [];
  const blankLine = () => {
    if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
  };

  lines.push(recipe.title);

  const meta: string[] = [];
  if (recipe.category) meta.push(`${he.recipe.categoryLabel}: ${recipe.category.name}`);
  if (recipe.prepTimeMinutes !== null) {
    meta.push(`${he.recipe.meta.prep}: ${recipe.prepTimeMinutes} ${he.recipe.meta.minutes}`);
  }
  if (recipe.cookTimeMinutes !== null) {
    meta.push(`${he.recipe.meta.cook}: ${recipe.cookTimeMinutes} ${he.recipe.meta.minutes}`);
  }
  if (recipe.totalTimeMinutes !== null) {
    meta.push(`${he.recipe.meta.total}: ${recipe.totalTimeMinutes} ${he.recipe.meta.minutes}`);
  }
  const servings = recipe.servingsText ?? recipe.servings;
  if (servings !== null) meta.push(`${he.recipe.meta.servings}: ${servings}`);
  if (recipe.difficulty !== null) {
    meta.push(`${he.recipe.meta.difficulty}: ${he.difficulty[recipe.difficulty]}`);
  }
  if (meta.length > 0) {
    blankLine();
    lines.push(meta.join(" · "));
  }

  if (recipe.description) {
    blankLine();
    lines.push(recipe.description);
  }

  if (recipe.ingredients.length > 0) {
    blankLine();
    lines.push(`${he.recipe.ingredients}:`);
    for (const ingredient of recipe.ingredients) {
      const quantity = ingredient.originalQuantityText ?? ingredient.quantity;
      const amount = [quantity, ingredient.unit]
        .filter((value): value is string => Boolean(value && value.trim() !== ""))
        .join(" ");
      const extras: string[] = [];
      if (ingredient.notes) extras.push(ingredient.notes);
      if (ingredient.isOptional) extras.push(he.form.optional);
      lines.push(
        `- ${amount ? `${amount} ` : ""}${ingredient.name}${
          extras.length > 0 ? ` (${extras.join(", ")})` : ""
        }`,
      );
    }
  }

  if (recipe.steps.length > 0) {
    blankLine();
    lines.push(`${he.recipe.steps}:`);
    recipe.steps.forEach((step, index) => {
      const details: string[] = [];
      if (step.durationMinutes !== null) {
        details.push(`${step.durationMinutes} ${he.recipe.meta.minutes}`);
      }
      if (step.temperatureValue !== null) {
        details.push(
          `${step.temperatureValue}${step.temperatureUnit ? ` ${step.temperatureUnit}` : ""}`,
        );
      }
      if (step.notes) details.push(step.notes);
      lines.push(
        `${index + 1}. ${step.text}${details.length > 0 ? ` (${details.join(" · ")})` : ""}`,
      );
    });
  }

  if (recipe.notes) {
    blankLine();
    lines.push(`${he.recipe.notes}:`);
    lines.push(recipe.notes);
  }

  if (recipe.attempts.length > 0) {
    blankLine();
    lines.push(`${he.recipe.cookingHistory}:`);
    for (const attempt of recipe.attempts) {
      const parts = [formatDate(attempt.cookedAt), he.outcome[attempt.outcome]];
      if (attempt.rating !== null) {
        parts.push(`${he.recipeExport.rating}: ${attempt.rating}/5`);
      }
      lines.push(`- ${parts.join(" · ")}`);
      if (attempt.changesMade) lines.push(`  ${he.cooked.changes}: ${attempt.changesMade}`);
      if (attempt.notes) lines.push(`  ${he.cooked.notes}: ${attempt.notes}`);
    }
  }

  const sourceUrls = recipe.sources
    .map((source) => source.sourceUrl)
    .filter((sourceUrl) => sourceUrl !== "");
  if (sourceUrls.length > 0) {
    blankLine();
    lines.push(`${he.recipe.sources}:`);
    for (const sourceUrl of sourceUrls) lines.push(sourceUrl);
  }

  return `${lines.join("\n").trim()}\n`;
}
