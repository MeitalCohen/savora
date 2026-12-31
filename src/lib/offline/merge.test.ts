import { describe, expect, it } from "vitest";

import { mergeOfflineSnapshot } from "./merge";
import {
  OFFLINE_SNAPSHOT_VERSION,
  type OfflineRecipe,
  type OfflineSnapshot,
  type OfflineSnapshotDelta,
} from "./types";

function recipe(id: string, version: string): OfflineRecipe {
  return {
    id,
    title: `Recipe ${id}`,
    ownerId: "user-1",
    ownerName: "Meital",
    isFavorite: false,
    category: null,
    description: null,
    language: "he",
    status: "READY",
    difficulty: null,
    prepTimeMinutes: null,
    cookTimeMinutes: null,
    totalTimeMinutes: null,
    servings: null,
    servingsText: null,
    ingredientCount: 0,
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: "2026-01-01T10:00:00.000Z",
    deletedAt: null,
    sourceUrl: null,
    sourcePlatform: null,
    imageUrl: null,
    attemptCount: 0,
    latestOutcome: null,
    latestCookedAt: null,
    lastSuccessfulAt: null,
    notes: null,
    ingredients: [],
    steps: [],
    sources: [],
    attempts: [],
    version,
  };
}

const user = { id: "user-1", displayName: "Meital", username: "meital" };

function snapshot(recipes: OfflineRecipe[]): OfflineSnapshot {
  return {
    version: OFFLINE_SNAPSHOT_VERSION,
    generatedAt: "2026-01-02T10:00:00.000Z",
    user,
    recipes,
    categories: [],
  };
}

function delta(overrides: Partial<OfflineSnapshotDelta> = {}): OfflineSnapshotDelta {
  return {
    version: OFFLINE_SNAPSHOT_VERSION,
    generatedAt: "2026-01-03T10:00:00.000Z",
    user,
    full: false,
    recipes: [],
    removedRecipeIds: [],
    categories: [],
    ...overrides,
  };
}

describe("mergeOfflineSnapshot", () => {
  it("keeps untouched recipes, replaces changed ones, adds new ones, and drops removed ones", () => {
    const existing = snapshot([recipe("keep", "v1"), recipe("changed", "v1"), recipe("gone", "v1")]);

    const merged = mergeOfflineSnapshot(
      existing,
      delta({
        recipes: [recipe("changed", "v2"), recipe("added", "v1")],
        removedRecipeIds: ["gone"],
      }),
    );

    expect(Object.fromEntries(merged.recipes.map((item) => [item.id, item.version]))).toEqual({
      keep: "v1",
      changed: "v2",
      added: "v1",
    });
    expect(merged.generatedAt).toBe("2026-01-03T10:00:00.000Z");
  });

  it("replaces the whole copy when the server sends a full snapshot", () => {
    const existing = snapshot([recipe("old", "v1")]);

    const merged = mergeOfflineSnapshot(
      existing,
      delta({ full: true, recipes: [recipe("new", "v1")] }),
    );

    expect(merged.recipes.map((item) => item.id)).toEqual(["new"]);
  });

  it("discards a device copy that belongs to another user", () => {
    const existing = snapshot([recipe("old", "v1")]);

    const merged = mergeOfflineSnapshot(
      existing,
      delta({ user: { ...user, id: "user-2" }, recipes: [recipe("new", "v1")] }),
    );

    expect(merged.recipes.map((item) => item.id)).toEqual(["new"]);
    expect(merged.user.id).toBe("user-2");
  });
});
