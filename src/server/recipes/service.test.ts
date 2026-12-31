import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";

import {
  assignRecipesToCategory,
  createCategory,
  deleteCategory,
  shareCategoryByEmails,
} from "@/server/categories/service";
import { prisma } from "@/server/db";

import {
  OUTCOME_FILTERS,
  SORT_OPTIONS,
  parseLibraryQuery,
  parseRecipeFormData,
  type RecipeFormValues,
} from "./schema";
import {
  addCookingAttempt,
  createRecipe,
  deleteRecipe,
  findRecipesByTitle,
  getRecipe,
  getRecipeImage,
  listRecipeChoices,
  listRecipes,
  listRecipesPage,
  approveRecipe,
  countRecipes,
  countTrashedRecipes,
  listTrashedRecipes,
  platformFromUrl,
  purgeExpiredTrash,
  purgeRecipe,
  restoreRecipe,
  setRecipeFavorite,
  summarizeAttempts,
  trashRecipe,
  updateRecipe,
} from "./service";

async function resetDatabase(): Promise<void> {
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@test.invalid`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

function recipeValues(
  overrides: { fields?: Record<string, string>; ingredients?: unknown[]; steps?: unknown[] } = {},
): RecipeFormValues {
  const form = new FormData();
  const fields: Record<string, string> = { title: "עוגת תפוזים", ...overrides.fields };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set("ingredients", JSON.stringify(overrides.ingredients ?? []));
  form.set("steps", JSON.stringify(overrides.steps ?? []));

  const parsed = parseRecipeFormData(form);
  if (!parsed.ok) throw new Error(`fixture invalid: ${parsed.message}`);
  return parsed.data;
}

const libraryQuery = (patch: Partial<ReturnType<typeof parseLibraryQuery>> = {}) => ({
  ...parseLibraryQuery({}),
  ...patch,
});

beforeEach(async () => {
  await resetDatabase();
});

describe("createRecipe", () => {
  it("stores ingredients in order with parsed quantities and provenance", async () => {
    const ownerId = await createUser("meital");

    const recipeId = await createRecipe(
      ownerId,
      recipeValues({
        fields: {
          description: "עוגה בחושה",
          servings: "8",
          prepTime: "15",
          difficulty: "EASY",
          sourceUrl: "https://www.example.com/orange-cake",
        },
        ingredients: [
          { name: "קמח", quantity: "2", unit: "כוס" },
          { name: "סוכר", quantity: "1/2", unit: "כוס", notes: "סוכר חום" },
          { name: "מלח", quantity: "חופן" },
          { name: "אבקת אפייה", quantity: "", unit: "כפית", isOptional: true },
        ],
        steps: [
          { text: "מערבבים את המצרכים היבשים" },
          { text: "אופים", durationMinutes: "40", temperatureValue: "180", temperatureUnit: "°C" },
        ],
      }),
    );

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe).not.toBeNull();
    if (!recipe) return;

    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.servings).toBe("8");
    expect(recipe.prepTimeMinutes).toBe(15);
    expect(recipe.difficulty).toBe("EASY");

    expect(recipe.ingredients.map((ingredient) => ingredient.name)).toEqual([
      "קמח",
      "סוכר",
      "מלח",
      "אבקת אפייה",
    ]);
    expect(recipe.ingredients[0]).toMatchObject({ quantity: "2", unit: "כוס", position: 0 });
    expect(recipe.ingredients[1]).toMatchObject({
      quantity: "0.5",
      originalQuantityText: "1/2",
      notes: "סוכר חום",
    });
    // Unknown quantity stays unknown instead of being invented.
    expect(recipe.ingredients[2]).toMatchObject({ quantity: null, originalQuantityText: "חופן" });
    expect(recipe.ingredients[3].isOptional).toBe(true);

    expect(recipe.steps[0]).toMatchObject({ position: 0, durationMinutes: null });
    expect(recipe.steps[1]).toMatchObject({
      position: 1,
      durationMinutes: 40,
      temperatureValue: "180",
      temperatureUnit: "°C",
    });

    expect(recipe.sources).toHaveLength(1);
    expect(recipe.sources[0]).toMatchObject({
      platform: "example.com",
      sourceUrl: "https://www.example.com/orange-cake",
      sourceType: "RECIPE_WEBPAGE",
    });
  });

  it("keeps an ambiguous servings value as text", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { servings: "4-6" } }));

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe?.servings).toBeNull();
    expect(recipe?.servingsText).toBe("4-6");
  });

  it("does not create a source for a manual recipe", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues());
    expect((await getRecipe(ownerId, recipeId))?.sources).toEqual([]);
  });
});

describe("listRecipes", () => {
  it("searches by title and by ingredient name", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "עוגת שוקולד" } }));
    await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "מרק עוף" }, ingredients: [{ name: "שמיר" }] }),
    );

    const byTitle = await listRecipes(ownerId, libraryQuery({ q: "שוקולד" }));
    expect(byTitle.map((recipe) => recipe.title)).toEqual(["עוגת שוקולד"]);

    const byIngredient = await listRecipes(ownerId, libraryQuery({ q: "שמיר" }));
    expect(byIngredient.map((recipe) => recipe.title)).toEqual(["מרק עוף"]);

    const noMatch = await listRecipes(ownerId, libraryQuery({ q: "פיצה" }));
    expect(noMatch).toEqual([]);
  });

  it("filters by latest cooking outcome and by not-tried", async () => {
    const ownerId = await createUser("meital");
    const successId = await createRecipe(ownerId, recipeValues({ fields: { title: "הצלחה" } }));
    const failureId = await createRecipe(ownerId, recipeValues({ fields: { title: "כישלון" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "עוד לא ניסינו" } }));

    await addCookingAttempt(
      ownerId,
      successId,
      { outcome: "SUCCESSFUL", rating: "5", cookedAt: "", notes: "", changesMade: "" },
      new Date("2026-01-10T12:00:00Z"),
    );
    await addCookingAttempt(
      ownerId,
      failureId,
      { outcome: "UNSUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
      new Date("2026-01-11T12:00:00Z"),
    );

    const successful = await listRecipes(ownerId, libraryQuery({ outcome: "successful" }));
    expect(successful.map((recipe) => recipe.title)).toEqual(["הצלחה"]);

    const unsuccessful = await listRecipes(ownerId, libraryQuery({ outcome: "unsuccessful" }));
    expect(unsuccessful.map((recipe) => recipe.title)).toEqual(["כישלון"]);

    const notTried = await listRecipes(ownerId, libraryQuery({ outcome: "notTried" }));
    expect(notTried.map((recipe) => recipe.title)).toEqual(["עוד לא ניסינו"]);
  });

  it("uses the latest attempt as the recipe outcome", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues());

    await addCookingAttempt(
      ownerId,
      recipeId,
      { outcome: "UNSUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
      new Date("2026-01-01T12:00:00Z"),
    );
    await addCookingAttempt(
      ownerId,
      recipeId,
      { outcome: "SUCCESSFUL", rating: "4", cookedAt: "", notes: "הצלחה שנייה", changesMade: "פחות סוכר" },
      new Date("2026-02-01T12:00:00Z"),
    );

    const [summary] = await listRecipes(ownerId, libraryQuery());
    expect(summary.latestOutcome).toBe("SUCCESSFUL");
    expect(summary.attemptCount).toBe(2);
    expect(summary.lastSuccessfulAt).toBe("2026-02-01T12:00:00.000Z");

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe?.attempts[0]).toMatchObject({ rating: 4, notes: "הצלחה שנייה" });
  });

  it("sorts by title and hides archived recipes", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "בבא" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "אבא" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "ארכיון", status: "ARCHIVED" } }));

    const sorted = await listRecipes(ownerId, libraryQuery({ sort: "title" }));
    expect(sorted.map((recipe) => recipe.title)).toEqual(["אבא", "בבא"]);
  });

  it("scopes every query to the owner", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues());

    expect(await listRecipes(strangerId, libraryQuery())).toEqual([]);
    expect(await getRecipe(strangerId, recipeId)).toBeNull();
  });
});

describe("listRecipesPage", () => {
  it("slices the sorted list and reports totals", async () => {
    const ownerId = await createUser("meital");
    for (const title of ["א", "ב", "ג", "ד", "ה"]) {
      await createRecipe(ownerId, recipeValues({ fields: { title } }));
    }

    const first = await listRecipesPage(
      ownerId,
      libraryQuery({ page: 1, pageSize: 2, sort: "title" }),
    );
    expect(first.total).toBe(5);
    expect(first.pageCount).toBe(3);
    expect(first.items.map((recipe) => recipe.title)).toEqual(["א", "ב"]);

    const second = await listRecipesPage(
      ownerId,
      libraryQuery({ page: 2, pageSize: 2, sort: "title" }),
    );
    expect(second.items.map((recipe) => recipe.title)).toEqual(["ג", "ד"]);

    const last = await listRecipesPage(
      ownerId,
      libraryQuery({ page: 3, pageSize: 2, sort: "title" }),
    );
    expect(last.items.map((recipe) => recipe.title)).toEqual(["ה"]);
  });

  it("clamps an out-of-range page to the last page", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "א" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "ב" } }));

    const page = await listRecipesPage(ownerId, libraryQuery({ page: 99, pageSize: 2 }));
    expect(page.page).toBe(1);
    expect(page.items).toHaveLength(2);
    expect(page.pageCount).toBe(1);
  });

  it("returns a single empty page for an empty library", async () => {
    const ownerId = await createUser("meital");
    const page = await listRecipesPage(ownerId, libraryQuery({ page: 4, pageSize: 24 }));
    expect(page).toMatchObject({ items: [], page: 1, pageSize: 24, total: 0, pageCount: 1 });
  });

  it("matches the full list for every sort, outcome filter, and page", async () => {
    const ownerId = await createUser("meital");
    const titles = ["ג", "א", "ד", "ב"];
    const ids: string[] = [];
    for (const [index, title] of titles.entries()) {
      const id = await createRecipe(ownerId, recipeValues({ fields: { title } }));
      ids.push(id);
      // Explicit timestamps keep newest/favorites ordering deterministic.
      await prisma.recipe.update({
        where: { id },
        data: { createdAt: new Date(Date.UTC(2026, 0, index + 1)) },
      });
    }
    await setRecipeFavorite(ownerId, ids[1], true);
    await addCookingAttempt(
      ownerId,
      ids[0],
      { outcome: "SUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
      new Date("2026-02-01T12:00:00Z"),
    );
    await addCookingAttempt(
      ownerId,
      ids[2],
      { outcome: "UNSUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
      new Date("2026-02-02T12:00:00Z"),
    );

    for (const sort of SORT_OPTIONS) {
      for (const outcome of OUTCOME_FILTERS) {
        const full = await listRecipes(ownerId, libraryQuery({ sort, outcome }));
        const pageSize = 2;

        for (const requestedPage of [1, 2, 99]) {
          const page = await listRecipesPage(
            ownerId,
            libraryQuery({ sort, outcome, page: requestedPage, pageSize }),
          );
          const expectedPageCount = Math.max(1, Math.ceil(full.length / pageSize));
          const expectedPage = Math.min(requestedPage, expectedPageCount);
          const start = (expectedPage - 1) * pageSize;

          expect(page.total).toBe(full.length);
          expect(page.pageCount).toBe(expectedPageCount);
          expect(page.page).toBe(expectedPage);
          expect(page.items.map((recipe) => recipe.id)).toEqual(
            full.slice(start, start + pageSize).map((recipe) => recipe.id),
          );
        }
      }
    }
  });
});

describe("updateRecipe", () => {
  it("replaces ingredients and steps while keeping the existing source", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({
        fields: { sourceUrl: "https://example.com/first" },
        ingredients: [{ name: "קמח", quantity: "1" }],
        steps: [{ text: "שלב ראשון" }],
      }),
    );

    await updateRecipe(
      ownerId,
      recipeId,
      recipeValues({
        fields: { title: "עוגה מעודכנת", sourceUrl: "https://example.com/first" },
        ingredients: [{ name: "קמח מלא", quantity: "2" }],
        steps: [{ text: "שלב מעודכן" }],
      }),
    );

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe?.title).toBe("עוגה מעודכנת");
    expect(recipe?.ingredients).toHaveLength(1);
    expect(recipe?.ingredients[0]).toMatchObject({ name: "קמח מלא", quantity: "2" });
    expect(recipe?.steps.map((step) => step.text)).toEqual(["שלב מעודכן"]);
    expect(recipe?.sources).toHaveLength(1);
  });

  it("adds a new source when a different URL is supplied", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { sourceUrl: "https://example.com/first" } }),
    );

    await updateRecipe(
      ownerId,
      recipeId,
      recipeValues({ fields: { sourceUrl: "https://another.example.org/second" } }),
    );

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe?.sources.map((source) => source.sourceUrl).sort()).toEqual([
      "https://another.example.org/second",
      "https://example.com/first",
    ]);
  });

  it("refuses to update a recipe owned by someone else", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { title: "שלי" } }));

    await expect(updateRecipe(strangerId, recipeId, recipeValues())).rejects.toThrow(
      "RECIPE_NOT_FOUND",
    );
    expect((await getRecipe(ownerId, recipeId))?.title).toBe("שלי");
  });
});

describe("deleteRecipe", () => {
  it("removes the recipe and all of its children", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({
        fields: { sourceUrl: "https://example.com/r" },
        ingredients: [{ name: "קמח" }],
        steps: [{ text: "שלב" }],
      }),
    );
    await addCookingAttempt(
      ownerId,
      recipeId,
      { outcome: "SUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
      new Date(),
    );

    expect(await deleteRecipe(ownerId, recipeId)).toBe(true);

    expect(await getRecipe(ownerId, recipeId)).toBeNull();
    expect(await prisma.ingredient.count({ where: { recipeId } })).toBe(0);
    expect(await prisma.instructionStep.count({ where: { recipeId } })).toBe(0);
    expect(await prisma.recipeSource.count({ where: { recipeId } })).toBe(0);
    expect(await prisma.cookingAttempt.count({ where: { recipeId } })).toBe(0);
  });

  it("does not delete another owner's recipe", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues());

    expect(await deleteRecipe(strangerId, recipeId)).toBe(false);
    expect(await getRecipe(ownerId, recipeId)).not.toBeNull();
  });
});

describe("addCookingAttempt", () => {
  it("refuses to record an attempt on someone else's recipe", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues());

    await expect(
      addCookingAttempt(
        strangerId,
        recipeId,
        { outcome: "SUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
        new Date(),
      ),
    ).rejects.toThrow("RECIPE_NOT_FOUND");
  });

  it("supports many attempts with different outcomes", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues());

    for (const [outcome, date] of [
      ["SUCCESSFUL", "2026-01-01"],
      ["UNSUCCESSFUL", "2026-02-01"],
      ["MIXED", "2026-03-01"],
    ] as const) {
      await addCookingAttempt(
        ownerId,
        recipeId,
        { outcome, rating: "", cookedAt: "", notes: "", changesMade: "" },
        new Date(`${date}T12:00:00Z`),
      );
    }

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe?.attemptCount).toBe(3);
    expect(recipe?.latestOutcome).toBe("MIXED");
    expect(recipe?.attempts.map((attempt) => attempt.outcome)).toEqual([
      "MIXED",
      "UNSUCCESSFUL",
      "SUCCESSFUL",
    ]);
  });
});

describe("summarizeAttempts", () => {
  it("returns zeroed state for a recipe that was never cooked", () => {
    expect(summarizeAttempts([])).toEqual({
      attemptCount: 0,
      latestOutcome: null,
      latestCookedAt: null,
      lastSuccessfulAt: null,
    });
  });

  it("breaks ties on cookedAt using creation order", () => {
    const date = new Date("2026-01-01T12:00:00Z");
    const summary = summarizeAttempts([
      { outcome: "UNSUCCESSFUL", cookedAt: date, createdAt: new Date("2026-01-01T10:00:00Z") },
      { outcome: "SUCCESSFUL", cookedAt: date, createdAt: new Date("2026-01-01T11:00:00Z") },
    ]);

    expect(summary.latestOutcome).toBe("SUCCESSFUL");
    expect(summary.attemptCount).toBe(2);
  });
});

describe("platformFromUrl", () => {
  it("normalizes hostnames and falls back to manual", () => {
    expect(platformFromUrl("https://www.facebook.com/reel/123")).toBe("facebook.com");
    expect(platformFromUrl("https://Example.COM/path")).toBe("example.com");
    expect(platformFromUrl("")).toBe("manual");
    expect(platformFromUrl("nonsense")).toBe("manual");
  });
});

describe("favorites", () => {
  it("stars and unstars a recipe and exposes it in both DTOs", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { title: "מועדף" } }));

    expect((await getRecipe(ownerId, recipeId))?.isFavorite).toBe(false);

    expect(await setRecipeFavorite(ownerId, recipeId, true)).toBe(true);
    expect((await getRecipe(ownerId, recipeId))?.isFavorite).toBe(true);

    const [summary] = await listRecipes(ownerId, libraryQuery());
    expect(summary.isFavorite).toBe(true);

    expect(await setRecipeFavorite(ownerId, recipeId, false)).toBe(true);
    expect((await getRecipe(ownerId, recipeId))?.isFavorite).toBe(false);
  });

  it("filters the library down to favorites only", async () => {
    const ownerId = await createUser("meital");
    const starred = await createRecipe(ownerId, recipeValues({ fields: { title: "מועדף" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "רגיל" } }));
    await setRecipeFavorite(ownerId, starred, true);

    const favorites = await listRecipes(ownerId, libraryQuery({ favorites: true }));
    expect(favorites.map((recipe) => recipe.title)).toEqual(["מועדף"]);

    const all = await listRecipes(ownerId, libraryQuery());
    expect(all).toHaveLength(2);
  });

  it("puts favorites first with the dedicated sort", async () => {
    const ownerId = await createUser("meital");
    const older = await createRecipe(ownerId, recipeValues({ fields: { title: "ותיק" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "חדש" } }));
    // Explicit backdating keeps the assertion independent of the clock's resolution.
    await prisma.recipe.update({
      where: { id: older },
      data: { createdAt: new Date(Date.now() - 60_000) },
    });
    await setRecipeFavorite(ownerId, older, true);

    const byNewest = await listRecipes(ownerId, libraryQuery({ sort: "newest" }));
    expect(byNewest.map((recipe) => recipe.title)).toEqual(["חדש", "ותיק"]);

    const favoritesFirst = await listRecipes(ownerId, libraryQuery({ sort: "favorites" }));
    expect(favoritesFirst.map((recipe) => recipe.title)).toEqual(["ותיק", "חדש"]);
  });

  it("combines the favorites filter with search and outcome filters", async () => {
    const ownerId = await createUser("meital");
    const cake = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "עוגת שוקולד" }, ingredients: [{ name: "קקאו" }] }),
    );
    await createRecipe(ownerId, recipeValues({ fields: { title: "עוגת גבינה" } }));
    await setRecipeFavorite(ownerId, cake, true);

    const found = await listRecipes(ownerId, libraryQuery({ favorites: true, q: "שוקולד" }));
    expect(found.map((recipe) => recipe.title)).toEqual(["עוגת שוקולד"]);

    const notTriedFavorites = await listRecipes(
      ownerId,
      libraryQuery({ favorites: true, outcome: "notTried" }),
    );
    expect(notTriedFavorites.map((recipe) => recipe.title)).toEqual(["עוגת שוקולד"]);
  });

  it("refuses to star another owner's recipe", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues());

    expect(await setRecipeFavorite(strangerId, recipeId, true)).toBe(false);
    expect((await getRecipe(ownerId, recipeId))?.isFavorite).toBe(false);
  });
});

describe("trash", () => {
  it("moves a recipe out of the library and into the trash", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { title: "כישלון" } }));

    expect(await trashRecipe(ownerId, recipeId)).toBe(true);

    expect(await listRecipes(ownerId, libraryQuery())).toEqual([]);
    expect(await countRecipes(ownerId)).toBe(0);
    expect(await countTrashedRecipes(ownerId)).toBe(1);

    const [trashed] = await listTrashedRecipes(ownerId);
    expect(trashed.title).toBe("כישלון");
    expect(trashed.deletedAt).not.toBeNull();

    // Still readable directly, so the recipe page can offer restore/purge.
    expect((await getRecipe(ownerId, recipeId))?.deletedAt).not.toBeNull();
  });

  it("is a no-op when the recipe is already trashed or not owned", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues());

    expect(await trashRecipe(strangerId, recipeId)).toBe(false);
    expect(await trashRecipe(ownerId, recipeId)).toBe(true);
    expect(await trashRecipe(ownerId, recipeId)).toBe(false);
  });

  it("restores a trashed recipe back into the library", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { title: "לשחזור" } }));
    await trashRecipe(ownerId, recipeId);

    expect(await restoreRecipe(ownerId, recipeId)).toBe(true);
    expect((await getRecipe(ownerId, recipeId))?.deletedAt).toBeNull();
    expect((await listRecipes(ownerId, libraryQuery())).map((recipe) => recipe.title)).toEqual([
      "לשחזור",
    ]);
    expect(await countTrashedRecipes(ownerId)).toBe(0);
  });

  it("does not edit, cook, or star a trashed recipe", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues());
    await trashRecipe(ownerId, recipeId);

    await expect(updateRecipe(ownerId, recipeId, recipeValues())).rejects.toThrow(
      "RECIPE_NOT_FOUND",
    );

    await expect(
      addCookingAttempt(
        ownerId,
        recipeId,
        { outcome: "SUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
        new Date(),
      ),
    ).rejects.toThrow("RECIPE_NOT_FOUND");

    expect(await setRecipeFavorite(ownerId, recipeId, true)).toBe(false);
  });

  it("purges permanently, including children, and only from the trash", async () => {
    const ownerId = await createUser("meital");
    const trashed = await createRecipe(
      ownerId,
      recipeValues({
        fields: { sourceUrl: "https://example.com/x" },
        ingredients: [{ name: "קמח" }],
        steps: [{ text: "שלב" }],
      }),
    );
    await trashRecipe(ownerId, trashed);

    expect(await purgeRecipe(ownerId, trashed)).toBe(true);
    expect(await getRecipe(ownerId, trashed)).toBeNull();
    expect(await prisma.ingredient.count({ where: { recipeId: trashed } })).toBe(0);
    expect(await prisma.cookingAttempt.count({ where: { recipeId: trashed } })).toBe(0);

    // A live recipe cannot be purged by accident.
    const live = await createRecipe(ownerId, recipeValues());
    expect(await purgeRecipe(ownerId, live)).toBe(false);
    expect(await getRecipe(ownerId, live)).not.toBeNull();
  });

  it("sweeps only recipes whose retention window has passed", async () => {
    const ownerId = await createUser("meital");
    const expired = await createRecipe(ownerId, recipeValues({ fields: { title: "ישן" } }));
    const recent = await createRecipe(ownerId, recipeValues({ fields: { title: "חדש" } }));

    await trashRecipe(ownerId, expired);
    await trashRecipe(ownerId, recent);

    // Backdate one of them past the 7-day window.
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await prisma.recipe.update({ where: { id: expired }, data: { deletedAt: eightDaysAgo } });

    const purged = await purgeExpiredTrash();

    expect(purged).toBeGreaterThanOrEqual(1);
    expect(await getRecipe(ownerId, expired)).toBeNull();
    expect(await getRecipe(ownerId, recent)).not.toBeNull();
  });

  it("keeps trash operations owner-scoped", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, recipeValues());
    await trashRecipe(ownerId, recipeId);

    expect(await restoreRecipe(strangerId, recipeId)).toBe(false);
    expect(await purgeRecipe(strangerId, recipeId)).toBe(false);
    expect((await getRecipe(ownerId, recipeId))?.deletedAt).not.toBeNull();
  });
});

describe("approveRecipe", () => {
  it("confirms a needs-review draft as ready", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "מיובא", status: "NEEDS_REVIEW" } }),
    );

    expect((await getRecipe(ownerId, recipeId))?.status).toBe("NEEDS_REVIEW");
    expect(await approveRecipe(ownerId, recipeId)).toBe(true);
    expect((await getRecipe(ownerId, recipeId))?.status).toBe("READY");
  });

  it("approves a manual draft too", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { status: "DRAFT" } }));

    expect(await approveRecipe(ownerId, recipeId)).toBe(true);
    expect((await getRecipe(ownerId, recipeId))?.status).toBe("READY");
  });

  it("is a no-op for recipes that are already ready or archived", async () => {
    const ownerId = await createUser("meital");
    const ready = await createRecipe(ownerId, recipeValues());
    const archived = await createRecipe(ownerId, recipeValues({ fields: { status: "ARCHIVED" } }));

    expect(await approveRecipe(ownerId, ready)).toBe(false);
    expect(await approveRecipe(ownerId, archived)).toBe(false);
    expect((await getRecipe(ownerId, archived))?.status).toBe("ARCHIVED");
  });

  it("cannot approve a trashed recipe or someone else's recipe", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { status: "NEEDS_REVIEW" } }),
    );

    expect(await approveRecipe(strangerId, recipeId)).toBe(false);
    await trashRecipe(ownerId, recipeId);
    expect(await approveRecipe(ownerId, recipeId)).toBe(false);
    expect((await getRecipe(ownerId, recipeId))?.status).toBe("NEEDS_REVIEW");
  });
});

describe("findRecipesByTitle", () => {
  it("prefers exact normalized title matches over partial matches", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "עוגה" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "עוגת שוקולד" } }));

    const matches = await findRecipesByTitle(ownerId, "  עוגה  ");

    expect(matches.map((recipe) => recipe.title)).toEqual(["עוגה"]);
  });

  it("returns every exact duplicate and all partial matches when there is no exact hit", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "קציצות" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "קציצות" } }));
    await createRecipe(ownerId, recipeValues({ fields: { title: "קציצות בית" } }));

    expect((await findRecipesByTitle(ownerId, "קציצות")).map((r) => r.title)).toEqual([
      "קציצות",
      "קציצות",
    ]);
    expect((await findRecipesByTitle(ownerId, "קצי")).map((r) => r.title)).toHaveLength(3);
  });

  it("matches case and repeated whitespace, and excludes trash, archive, and other owners", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const live = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "  Pancakes   with  syrup " } }),
    );
    const trashed = await createRecipe(ownerId, recipeValues({ fields: { title: "pancakes" } }));
    await trashRecipe(ownerId, trashed);
    await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "pancakes", status: "ARCHIVED" } }),
    );
    await createRecipe(strangerId, recipeValues({ fields: { title: "pancakes" } }));

    const matches = await findRecipesByTitle(ownerId, "pancakes with syrup");

    expect(matches.map((recipe) => recipe.id)).toEqual([live]);
  });

  it("returns an empty list for a blank or unknown name", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "קציצות" } }));

    expect(await findRecipesByTitle(ownerId, "   ")).toEqual([]);
    expect(await findRecipesByTitle(ownerId, "לא קיים")).toEqual([]);
  });
});

describe("library summary provenance", () => {
  it("exposes the primary source for imported recipes", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(
      ownerId,
      recipeValues({ fields: { sourceUrl: "https://www.example.com/orange-cake" } }),
    );

    const [summary] = await listRecipes(ownerId, libraryQuery());
    expect(summary.sourceUrl).toBe("https://www.example.com/orange-cake");
    expect(summary.sourcePlatform).toBe("example.com");
  });

  it("leaves the source empty for a manual recipe", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues());

    const [summary] = await listRecipes(ownerId, libraryQuery());
    expect(summary.sourceUrl).toBeNull();
    expect(summary.sourcePlatform).toBeNull();
  });

  it("carries the saved date (createdAt) for the card", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues());

    const [summary] = await listRecipes(ownerId, libraryQuery());
    expect(Date.parse(summary.createdAt)).not.toBeNaN();
  });
});

describe("recipe categories", () => {
  it("creates a new category while inserting a recipe", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "עוגת גבינה", newCategoryName: "עוגות" } }),
    );

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe?.category?.name).toBe("עוגות");

    const [summary] = await listRecipes(ownerId, libraryQuery());
    expect(summary.category).toEqual({ id: recipe?.category?.id, name: "עוגות" });
  });

  it("reuses an existing category with the same name instead of duplicating it", async () => {
    const ownerId = await createUser("meital");
    await createRecipe(ownerId, recipeValues({ fields: { title: "עוגה", newCategoryName: "עוגות" } }));
    await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "עוגיות", newCategoryName: "  עוגות " } }),
    );

    const categories = await prisma.recipeCategory.findMany({ where: { ownerId } });
    expect(categories).toHaveLength(1);
  });

  it("files a recipe into an existing owned category when editing", async () => {
    const ownerId = await createUser("meital");
    const category = await prisma.recipeCategory.create({
      data: { ownerId, name: "מרקים" },
      select: { id: true },
    });
    const recipeId = await createRecipe(ownerId, recipeValues({ fields: { title: "מרק" } }));

    await updateRecipe(
      ownerId,
      recipeId,
      recipeValues({ fields: { title: "מרק", categoryId: category.id } }),
    );

    expect((await getRecipe(ownerId, recipeId))?.category?.name).toBe("מרקים");
  });

  it("ignores a category id that belongs to another owner", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const foreign = await prisma.recipeCategory.create({
      data: { ownerId: strangerId, name: "שלהם" },
      select: { id: true },
    });

    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { categoryId: foreign.id } }),
    );

    expect((await getRecipe(ownerId, recipeId))?.category).toBeNull();
  });

  it("searches by category name and filters by category", async () => {
    const ownerId = await createUser("meital");
    const cakeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "קינוח מתוק", newCategoryName: "מאפים" } }),
    );
    await createRecipe(ownerId, recipeValues({ fields: { title: "מרק ירקות" } }));
    const category = await prisma.recipeCategory.findFirstOrThrow({
      where: { ownerId, name: "מאפים" },
      select: { id: true },
    });

    const byCategoryName = await listRecipes(ownerId, libraryQuery({ q: "מאפים" }));
    expect(byCategoryName.map((recipe) => recipe.id)).toEqual([cakeId]);

    const inCategory = await listRecipes(ownerId, libraryQuery({ category: category.id }));
    expect(inCategory.map((recipe) => recipe.id)).toEqual([cakeId]);

    const unfiled = await listRecipes(ownerId, libraryQuery({ category: "none" }));
    expect(unfiled.map((recipe) => recipe.title)).toEqual(["מרק ירקות"]);
  });

  it("leaves the recipe unfiled when its category is deleted", async () => {
    const ownerId = await createUser("meital");
    const category = await prisma.recipeCategory.create({
      data: { ownerId, name: "זמני" },
      select: { id: true },
    });
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "נשאר", categoryId: category.id } }),
    );

    await deleteCategory(ownerId, category.id);

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe).not.toBeNull();
    expect(recipe?.category).toBeNull();
  });

  it("filters a parent folder to include the recipes in its subfolders", async () => {
    const ownerId = await createUser("meital");
    const parent = await createCategory(ownerId, "מאפים");
    const child = await createCategory(ownerId, "עוגות", parent.id);

    const parentRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "לחם", categoryId: parent.id } }),
    );
    const childRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "עוגה", categoryId: child.id } }),
    );
    await createRecipe(ownerId, recipeValues({ fields: { title: "מרק" } }));

    const inParent = await listRecipes(ownerId, libraryQuery({ category: parent.id }));
    expect(new Set(inParent.map((recipe) => recipe.id))).toEqual(
      new Set([parentRecipe, childRecipe]),
    );

    const inChild = await listRecipes(ownerId, libraryQuery({ category: child.id }));
    expect(inChild.map((recipe) => recipe.id)).toEqual([childRecipe]);
  });

  it("shows shared-folder recipes to both sides and lets shared users add recipes", async () => {
    const ownerId = await createUser("owner");
    const friendId = await createUser("friend");
    const strangerId = await createUser("stranger");
    const root = await createCategory(ownerId, "משותף");
    const child = await createCategory(ownerId, "תת", root.id);
    const privateFolder = await createCategory(ownerId, "פרטי");
    await shareCategoryByEmails(ownerId, root.id, ["friend@test.invalid"], true);

    const ownerRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "של בעלים", categoryId: child.id } }),
    );
    const privateRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "פרטי", categoryId: privateFolder.id } }),
    );
    // The shared user files their own recipe into the shared subfolder.
    const friendRecipe = await createRecipe(
      friendId,
      recipeValues({ fields: { title: "של חבר", categoryId: child.id } }),
    );

    const ownerList = await listRecipes(ownerId, libraryQuery());
    expect(ownerList.map((recipe) => recipe.id)).toEqual(
      expect.arrayContaining([ownerRecipe, friendRecipe]),
    );
    expect(ownerList.find((recipe) => recipe.id === friendRecipe)?.ownerName).toBe("friend");

    const friendList = await listRecipes(friendId, libraryQuery());
    expect(friendList.map((recipe) => recipe.id)).toEqual(
      expect.arrayContaining([ownerRecipe, friendRecipe]),
    );
    expect(friendList.map((recipe) => recipe.id)).not.toContain(privateRecipe);
    expect(friendList.find((recipe) => recipe.id === ownerRecipe)?.ownerName).toBe("owner");

    const inRoot = await listRecipes(friendId, libraryQuery({ category: root.id }));
    expect(new Set(inRoot.map((recipe) => recipe.id))).toEqual(
      new Set([ownerRecipe, friendRecipe]),
    );
    const inPrivate = await listRecipes(friendId, libraryQuery({ category: privateFolder.id }));
    expect(inPrivate).toEqual([]);

    // Viewing a shared recipe works; private/foreign recipes stay hidden.
    expect((await getRecipe(friendId, ownerRecipe))?.ownerName).toBe("owner");
    await expect(getRecipe(friendId, privateRecipe)).resolves.toBeNull();
    await expect(getRecipe(strangerId, ownerRecipe)).resolves.toBeNull();

    // A shared user can move their own recipe into the shared folder, but cannot edit the owner's.
    const unfiled = await createRecipe(friendId, recipeValues({ fields: { title: "שלי" } }));
    await expect(assignRecipesToCategory(friendId, [unfiled], child.id)).resolves.toBe(1);
    await expect(
      updateRecipe(friendId, ownerRecipe, recipeValues({ fields: { title: "שינוי" } })),
    ).rejects.toThrow("RECIPE_NOT_FOUND");
  });

  it("sharing only a subfolder does not expose its parent or sibling recipes", async () => {
    const ownerId = await createUser("owner");
    const friendId = await createUser("friend");
    const root = await createCategory(ownerId, "אב");
    const sharedChild = await createCategory(ownerId, "משותף", root.id);
    const sibling = await createCategory(ownerId, "אח", root.id);
    const hiddenGrandchild = await createCategory(ownerId, "נסתר", sharedChild.id);
    await shareCategoryByEmails(ownerId, sharedChild.id, ["friend@test.invalid"], false);

    const rootRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "באב", categoryId: root.id } }),
    );
    const siblingRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "באח", categoryId: sibling.id } }),
    );
    const sharedRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "במשותף", categoryId: sharedChild.id } }),
    );
    const hiddenRecipe = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "בנכד", categoryId: hiddenGrandchild.id } }),
    );

    const visible = await listRecipes(friendId, libraryQuery());
    expect(visible.map((recipe) => recipe.id)).toEqual([sharedRecipe]);
    for (const hiddenId of [rootRecipe, siblingRecipe, hiddenRecipe]) {
      await expect(getRecipe(friendId, hiddenId)).resolves.toBeNull();
    }
  });
});

describe("listRecipeChoices", () => {
  it("lists live owned recipes with their folder and excludes trash, archive, and other owners", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const category = await prisma.recipeCategory.create({
      data: { ownerId, name: "עוגות" },
      select: { id: true },
    });
    const cake = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "עוגה", categoryId: category.id } }),
    );
    const soup = await createRecipe(ownerId, recipeValues({ fields: { title: "מרק" } }));
    const trashed = await createRecipe(ownerId, recipeValues({ fields: { title: "בסל" } }));
    await trashRecipe(ownerId, trashed);
    await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "בארכיון", status: "ARCHIVED" } }),
    );
    await createRecipe(strangerId, recipeValues({ fields: { title: "שלהם" } }));

    const choices = await listRecipeChoices(ownerId);

    expect(choices).toHaveLength(2);
    expect(choices).toEqual(
      expect.arrayContaining([
        { id: cake, title: "עוגה", categoryId: category.id },
        { id: soup, title: "מרק", categoryId: null },
      ]),
    );
  });
});

describe("recipe images", () => {
  async function pngDataUrl(width = 2400, height = 1200): Promise<string> {
    const png = await sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 200, g: 100, b: 50 },
      },
    })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  }

  it("stores an uploaded photo as a resized JPEG and exposes its URL", async () => {
    const ownerId = await createUser("meital");
    const recipeId = await createRecipe(
      ownerId,
      recipeValues({ fields: { title: "עוגה" } }),
    );

    await updateRecipe(ownerId, recipeId, {
      ...recipeValues({ fields: { title: "עוגה" } }),
      imageData: await pngDataUrl(),
      removeImage: false,
    });

    const recipe = await getRecipe(ownerId, recipeId);
    expect(recipe).not.toBeNull();
    expect(recipe?.imageUrl).toBe(`/api/recipes/${recipeId}/image?v=${Date.parse(recipe!.updatedAt)}`);

    const image = await getRecipeImage(ownerId, recipeId);
    expect(image?.mimeType).toBe("image/jpeg");
    expect(image).not.toBeNull();
    const meta = await sharp(Buffer.from(image!.data)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1600);
    expect(meta.height).toBe(800);
  });

  it("keeps the current photo on edits without a new image and clears it on remove", async () => {
    const ownerId = await createUser("meital");
    const base = recipeValues({ fields: { title: "מרק" } });
    const recipeId = await createRecipe(ownerId, {
      ...base,
      imageData: await pngDataUrl(400, 300),
      removeImage: false,
    });

    const kept = await getRecipeImage(ownerId, recipeId);
    expect(kept).not.toBeNull();

    await updateRecipe(ownerId, recipeId, recipeValues({ fields: { title: "מרק חדש" } }));
    expect(await getRecipeImage(ownerId, recipeId)).not.toBeNull();

    await updateRecipe(ownerId, recipeId, {
      ...recipeValues({ fields: { title: "מרק חדש" } }),
      removeImage: true,
    });
    expect(await getRecipeImage(ownerId, recipeId)).toBeNull();
    expect((await getRecipe(ownerId, recipeId))?.imageUrl).toBeNull();
  });

  it("does not let another user read a shared-folder recipe image without access", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const recipeId = await createRecipe(ownerId, {
      ...recipeValues({ fields: { title: "עוגה" } }),
      imageData: await pngDataUrl(10, 10),
      removeImage: false,
    });

    expect(await getRecipeImage(strangerId, recipeId)).toBeNull();
  });
});
