import { describe, expect, it } from "vitest";

import {
  buildOfflineLibraryPath,
  countOfflineFolderRecipes,
  filterOfflineRecipes,
  normalizeOfflinePath,
  parseOfflineView,
} from "./query";
import type {
  OfflineCategory,
  OfflineRecipe,
  OfflineSnapshot,
} from "./types";

function recipe(overrides: Partial<OfflineRecipe> & { id: string; title: string }): OfflineRecipe {
  return {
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
    version: "v1",
    ...overrides,
  };
}

function category(
  id: string,
  name: string,
  parentId: string | null,
  label = name,
): OfflineCategory {
  return { id, name, parentId, label, isShared: false, sharedBy: null };
}

const snapshot: OfflineSnapshot = {
  version: 3,
  generatedAt: "2026-01-02T10:00:00.000Z",
  user: { id: "user-1", displayName: "Meital", username: "meital" },
  categories: [
    category("desserts", "קינוחים", null),
    category("cakes", "עוגות", "desserts", "— עוגות"),
  ],
  recipes: [
    recipe({
      id: "cake",
      title: "Chocolate cake",
      category: { id: "cakes", name: "עוגות" },
      isFavorite: true,
      ingredients: [
        {
          id: "i1",
          position: 0,
          name: "chocolate",
          quantity: null,
          unit: null,
          originalQuantityText: null,
          notes: null,
          isOptional: false,
          confidence: null,
        },
      ],
      createdAt: "2026-01-03T10:00:00.000Z",
    }),
    recipe({
      id: "shared-cake",
      title: "Shared cake",
      ownerId: "user-2",
      ownerName: "Other",
      category: { id: "cakes", name: "עוגות" },
      isFavorite: true,
      createdAt: "2026-01-02T10:00:00.000Z",
    }),
    recipe({
      id: "soup",
      title: "Soup",
      ingredients: [
        {
          id: "i2",
          position: 0,
          name: "carrot",
          quantity: null,
          unit: null,
          originalQuantityText: null,
          notes: null,
          isOptional: false,
          confidence: null,
        },
      ],
      createdAt: "2026-01-01T10:00:00.000Z",
    }),
    recipe({
      id: "pie",
      title: "Pie",
      category: { id: "desserts", name: "קינוחים" },
      createdAt: "2026-01-02T11:00:00.000Z",
    }),
  ],
};

describe("offline path helpers", () => {
  it("only accepts same-origin absolute paths", () => {
    expect(normalizeOfflinePath("/recipes/1")).toBe("/recipes/1");
    expect(normalizeOfflinePath("//evil.example")).toBe("/");
    expect(normalizeOfflinePath("https://evil.example/x")).toBe("/");
    expect(normalizeOfflinePath("")).toBe("/");
  });

  it("parses recipe, folder, and library views", () => {
    expect(parseOfflineView("/recipes/cake%201")).toEqual({
      kind: "recipe",
      id: "cake 1",
    });
    expect(parseOfflineView("/folders")).toEqual({ kind: "folders" });
    expect(parseOfflineView("/?q=%D7%A9%D7%95%D7%A7%D7%95%D7%9C%D7%93&category=cakes&favorites=1")).toEqual({
      kind: "library",
      query: { q: "שוקולד", category: "cakes", favorites: true },
    });
    expect(parseOfflineView("/")).toEqual({
      kind: "library",
      query: { q: "", category: "all", favorites: false },
    });
  });

  it("builds the library path back from a query", () => {
    expect(buildOfflineLibraryPath({ q: "", category: "all", favorites: false })).toBe("/");
    expect(
      buildOfflineLibraryPath({ q: "cake", category: "cakes", favorites: true }),
    ).toBe("/?q=cake&category=cakes&favorites=1");
  });
});

describe("filterOfflineRecipes", () => {
  it("matches title, ingredient, and folder names, newest first", () => {
    const all = filterOfflineRecipes(snapshot, {
      q: "",
      category: "all",
      favorites: false,
    });
    expect(all.map((item) => item.id)).toEqual(["cake", "pie", "shared-cake", "soup"]);

    expect(
      filterOfflineRecipes(snapshot, { q: "chocolate", category: "all", favorites: false }).map(
        (item) => item.id,
      ),
    ).toEqual(["cake"]);
    expect(
      filterOfflineRecipes(snapshot, { q: "carrot", category: "all", favorites: false }).map(
        (item) => item.id,
      ),
    ).toEqual(["soup"]);
    expect(
      filterOfflineRecipes(snapshot, { q: "עוגות", category: "all", favorites: false }).map(
        (item) => item.id,
      ),
    ).toEqual(["cake", "shared-cake"]);
  });

  it("includes nested folders in a parent-folder filter", () => {
    expect(
      filterOfflineRecipes(snapshot, {
        q: "",
        category: "desserts",
        favorites: false,
      }).map((item) => item.id),
    ).toEqual(["cake", "pie", "shared-cake"]);

    expect(
      filterOfflineRecipes(snapshot, {
        q: "",
        category: "none",
        favorites: false,
      }).map((item) => item.id),
    ).toEqual(["soup"]);
  });

  it("keeps favorites owner-scoped, like the online library", () => {
    expect(
      filterOfflineRecipes(snapshot, {
        q: "",
        category: "all",
        favorites: true,
      }).map((item) => item.id),
    ).toEqual(["cake"]);
  });

  it("counts recipes in a folder subtree", () => {
    expect(countOfflineFolderRecipes(snapshot, "cakes")).toBe(2);
    expect(countOfflineFolderRecipes(snapshot, "desserts")).toBe(3);
  });
});
