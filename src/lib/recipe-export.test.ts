import { describe, expect, it } from "vitest";

import type { RecipeDetailDto } from "@/server/recipes/service";

import { buildRecipeExportText } from "./recipe-export";

function recipe(overrides: Partial<RecipeDetailDto> = {}): RecipeDetailDto {
  return {
    id: "recipe-1",
    title: "קציצות",
    ownerId: "user-1",
    ownerName: "Meital",
    isFavorite: false,
    category: { id: "cat-1", name: "מאפים" },
    description: "קציצות עגולות",
    status: "READY",
    difficulty: "EASY",
    prepTimeMinutes: 10,
    cookTimeMinutes: 20,
    totalTimeMinutes: 30,
    servings: "4",
    servingsText: null,
    ingredientCount: 1,
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    deletedAt: null,
    sourceUrl: "https://www.example.com/recipe",
    sourcePlatform: "example.com",
    imageUrl: null,
    attemptCount: 1,
    latestOutcome: "SUCCESSFUL",
    latestCookedAt: "2026-12-20T10:00:00.000Z",
    lastSuccessfulAt: "2026-12-20T10:00:00.000Z",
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
        notes: "טחון גס",
        isOptional: false,
        confidence: "HIGH",
      },
    ],
    steps: [
      {
        id: "step-1",
        position: 0,
        text: "מערבבים ומייצרים קציצות",
        durationMinutes: 15,
        temperatureValue: null,
        temperatureUnit: null,
        notes: "בעדינות",
      },
    ],
    sources: [
      {
        id: "source-1",
        platform: "example.com",
        sourceUrl: "https://www.example.com/recipe",
        externalId: null,
        sourceType: "RECIPE_WEBPAGE",
        accessStatus: "SUCCESS",
        sourceTitle: null,
        sourceAuthor: null,
        retrievedAt: "2026-12-16T10:00:00.000Z",
      },
    ],
    attempts: [
      {
        id: "attempt-1",
        cookedAt: "2026-12-20T10:00:00.000Z",
        outcome: "SUCCESSFUL",
        rating: 5,
        notes: "יצא מעולה",
        changesMade: "הוספתי שום",
      },
    ],
    ...overrides,
  };
}

describe("buildRecipeExportText", () => {
  it("includes ingredients, steps, recipe notes, and cooking changes and notes", () => {
    const text = buildRecipeExportText(recipe());

    expect(text).toContain("קציצות");
    expect(text).toContain("מאפים");
    expect(text).toContain("500 גרם בקר טחון");
    expect(text).toContain("1. מערבבים ומייצרים קציצות");
    expect(text).toContain("אפשר להקפיא");
    expect(text).toContain("הוספתי שום");
    expect(text).toContain("יצא מעולה");
    expect(text).toContain("דירוג: 5/5");
    expect(text).toContain("https://www.example.com/recipe");
    // Content only: no link back to the site itself.
    expect(text).not.toContain("/recipes/");
  });

  it("omits empty sections instead of leaving invented values", () => {
    const text = buildRecipeExportText(
      recipe({
        category: null,
        description: null,
        notes: null,
        difficulty: null,
        servings: null,
        ingredients: [],
        steps: [],
        attempts: [],
        sources: [],
        prepTimeMinutes: null,
        cookTimeMinutes: null,
        totalTimeMinutes: null,
      }),
    );

    expect(text.trim()).toBe("קציצות");
  });
});
