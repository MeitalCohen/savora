import { describe, expect, it } from "vitest";

import type { RecipeDetailDto } from "@/server/recipes/service";

import { en } from "../i18n/en";
import { he } from "../i18n/he";

import { formatRecipeMessage } from "./recipe";

function recipe(overrides: Partial<RecipeDetailDto> = {}): RecipeDetailDto {
  return {
    id: "recipe-1",
    title: "קציצות",
    ownerId: "user-1",
    ownerName: "Meital",
    isFavorite: false,
    category: null,
    description: "קציצות עגולות",
    status: "NEEDS_REVIEW",
    difficulty: "EASY",
    prepTimeMinutes: 10,
    cookTimeMinutes: 20,
    totalTimeMinutes: 30,
    servings: "4",
    servingsText: null,
    ingredientCount: 3,
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    deletedAt: null,
    sourceUrl: "https://www.facebook.com/somevideo",
    sourcePlatform: "facebook",
    imageUrl: null,
    attemptCount: 0,
    latestOutcome: null,
    latestCookedAt: null,
    lastSuccessfulAt: null,
    language: "he",
    notes: "אפשר להקפיא",
    ingredients: [
      {
        id: "ing-1",
        position: 0,
        name: "בקר טחון",
        quantity: "500",
        unit: "גרם",
        originalQuantityText: null,
        notes: null,
        isOptional: false,
        confidence: "HIGH",
      },
      {
        id: "ing-2",
        position: 1,
        name: "מלח",
        quantity: null,
        unit: null,
        originalQuantityText: "חופן",
        notes: "דק",
        isOptional: true,
        confidence: "LOW",
      },
    ],
    steps: [
      {
        id: "step-1",
        position: 0,
        text: "מערבבים הכול.",
        durationMinutes: 5,
        temperatureValue: null,
        temperatureUnit: null,
        notes: null,
      },
      {
        id: "step-2",
        position: 1,
        text: "מטגנים עד להזהבה.",
        durationMinutes: 10,
        temperatureValue: "180",
        temperatureUnit: "C",
        notes: "באש בינונית",
      },
    ],
    sources: [],
    attempts: [],
    ...overrides,
  };
}

const context = {
  messages: he,
  sourceUrl: "https://www.facebook.com/somevideo",
  recipeUrl: "http://localhost:3000/recipes/recipe-1",
};

describe("formatRecipeMessage", () => {
  it("includes the whole recipe and both links when everything fits", () => {
    const message = formatRecipeMessage(recipe(), context);

    expect(message).toContain("🍽 קציצות");
    expect(message).toContain("קציצות עגולות");
    expect(message).toContain("זמן הכנה: 10 דקות");
    expect(message).toContain("מצרכים:");
    expect(message).toContain("500 גרם בקר טחון");
    expect(message).toContain("חופן מלח (רשות · דק · ודאות נמוכה)");
    expect(message).toContain("אופן ההכנה:");
    expect(message).toContain("1. מערבבים הכול. (5 דקות)");
    expect(message).toContain("2. מטגנים עד להזהבה. (10 דקות · 180 C · באש בינונית)");
    expect(message).toContain("הערות:\nאפשר להקפיא");
    expect(message).toContain(`מקור: ${context.sourceUrl}`);
    expect(message).toContain(`באתר: ${context.recipeUrl}`);
    expect(message).toContain(he.draftWarning);
    expect(message.length).toBeLessThanOrEqual(4000);
    expect(message).not.toContain(he.stepsTruncated);
  });

  it("shortens only the cooking steps and keeps every ingredient plus both URLs", () => {
    const longSteps = Array.from({ length: 12 }, (_, index) => ({
      id: `step-${index}`,
      position: index,
      text: `שלב ארוך מספר ${index + 1}: ${"לערבב ולבשל ".repeat(12)}`,
      durationMinutes: null,
      temperatureValue: null,
      temperatureUnit: null,
      notes: null,
    }));

    const message = formatRecipeMessage(recipe({ steps: longSteps }), context, 800);

    expect(message.length).toBeLessThanOrEqual(800);
    expect(message).toContain("500 גרם בקר טחון");
    expect(message).toContain("חופן מלח");
    expect(message).toContain(context.sourceUrl);
    expect(message).toContain(context.recipeUrl);
    expect(message).toContain(he.stepsTruncated);
    expect(message).not.toContain("שלב ארוך מספר 12");
  });

  it("drops optional description/notes before touching ingredients or links", () => {
    const description = "תיאור ".repeat(700);
    const notes = "הערה ".repeat(700);

    const message = formatRecipeMessage(
      recipe({ description, notes }),
      context,
      700,
    );

    expect(message.length).toBeLessThanOrEqual(700);
    expect(message).toContain("500 גרם בקר טחון");
    expect(message).toContain("חופן מלח");
    expect(message).toContain(context.sourceUrl);
    expect(message).toContain(context.recipeUrl);
    expect(message).not.toContain(description);
    expect(message).not.toContain(notes);
  });

  it("uses English labels when configured with the English dictionary", () => {
    const message = formatRecipeMessage(recipe(), { ...context, messages: en });

    expect(message).toContain("Ingredients:");
    expect(message).toContain("Instructions:");
    expect(message).toContain("Notes:");
    expect(message).toContain("Source:");
    expect(message).toContain("Recipe link:");
  });
});
