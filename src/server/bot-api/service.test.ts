import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { getShoppingList, createShoppingList } from "@/server/shopping-list/service";

import {
  addRecipeToCurrentShoppingListForBot,
  botUserActive,
  botUserExists,
  getBotImportState,
  getBotRecipe,
} from "./service";

const BASE_URL = "https://recipes.example";

async function resetDatabase(): Promise<void> {
  await prisma.botImportEvent.deleteMany();
  await prisma.shoppingListItem.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

async function createRecipe(
  ownerId: string,
  title: string,
  options: {
    ingredients?: Array<{ name: string; quantity?: string; unit?: string }>;
    sourceUrl?: string;
    deletedAt?: Date | null;
  } = {},
): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: "READY",
      deletedAt: options.deletedAt ?? null,
      ingredients: {
        create: (options.ingredients ?? []).map((ingredient, index) => ({
          position: index,
          name: ingredient.name,
          quantity: ingredient.quantity ?? null,
          unit: ingredient.unit ?? null,
        })),
      },
      steps: { create: [{ position: 0, text: "לערבב ולאפות" }] },
      ...(options.sourceUrl
        ? {
            sources: {
              create: {
                platform: "example.com",
                sourceUrl: options.sourceUrl,
                sourceType: "RECIPE_WEBPAGE",
                accessStatus: "SUCCESS",
              },
            },
          }
        : {}),
    },
    select: { id: true },
  });
  return recipe.id;
}

async function createJob(
  ownerId: string,
  options: {
    id?: string;
    submittedUrl?: string;
    status?: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "BLOCKED";
    recipeId?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
  } = {},
): Promise<string> {
  const job = await prisma.importJob.create({
    data: {
      ...(options.id ? { id: options.id } : {}),
      ownerId,
      submittedUrl: options.submittedUrl ?? "https://www.facebook.com/reel/123",
      inputChannel: "BOT",
      status: options.status ?? "COMPLETED",
      recipeId: options.recipeId ?? null,
      errorCode: options.errorCode ?? null,
      errorMessage: options.errorMessage ?? null,
    },
    select: { id: true },
  });
  return job.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("botUserExists", () => {
  it("checks whether the user id points at a real owner", async () => {
    const userId = await createUser();
    expect(await botUserExists(userId)).toBe(true);
    expect(await botUserExists("missing-user")).toBe(false);
  });
});

describe("getBotRecipe", () => {
  it("returns the whole recipe with the origin link and the site link", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגת תפוזים", {
      ingredients: [
        { name: "קמח", quantity: "2", unit: "כוס" },
        { name: "ביצים" },
      ],
      sourceUrl: "https://blog.example/orange-cake",
    });
    await createJob(ownerId, {
      submittedUrl: "https://www.facebook.com/reel/123",
      status: "COMPLETED",
      recipeId,
    });

    const result = await getBotRecipe(recipeId, BASE_URL);
    expect(result).not.toBeNull();
    expect(result?.recipe.title).toBe("עוגת תפוזים");
    expect(result?.recipe.ingredients).toHaveLength(2);
    expect(result?.recipe.steps).toHaveLength(1);
    expect(result?.recipe.sources[0]?.sourceUrl).toBe("https://blog.example/orange-cake");
    expect(result?.links).toEqual({
      origin: "https://www.facebook.com/reel/123",
      recipe: `${BASE_URL}/recipes/${recipeId}`,
    });
    expect(result?.recipe.recipeUrl).toBe(`${BASE_URL}/recipes/${recipeId}`);
  });

  it("falls back to the recipe source when there is no import job and hides trashed recipes", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", {
      ingredients: [{ name: "קמח" }],
      sourceUrl: "https://blog.example/cake",
    });

    const result = await getBotRecipe(recipeId, BASE_URL);
    expect(result?.links.origin).toBe("https://blog.example/cake");

    await prisma.recipe.update({ where: { id: recipeId }, data: { deletedAt: new Date() } });
    expect(await getBotRecipe(recipeId, BASE_URL)).toBeNull();
    expect(await getBotRecipe("missing-recipe", BASE_URL)).toBeNull();
  });

  it("enforces the optional owner scope when a userId is supplied", async () => {
    const ownerId = await createUser();
    const otherId = await createUser("other");
    const recipeId = await createRecipe(ownerId, "עוגה", { ingredients: [{ name: "קמח" }] });

    expect(await getBotRecipe(recipeId, BASE_URL, ownerId)).not.toBeNull();
    expect(await getBotRecipe(recipeId, BASE_URL, otherId)).toBeNull();
  });
});

describe("disabled owners", () => {
  it("hides recipes/imports and refuses shopping-list writes once the owner is disabled", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", {
      ingredients: [{ name: "קמח" }],
    });
    const jobId = await createJob(ownerId, { status: "QUEUED" });

    await prisma.user.update({ where: { id: ownerId }, data: { disabledAt: new Date() } });

    expect(await botUserActive(ownerId)).toBe(false);
    expect(await getBotRecipe(recipeId, BASE_URL)).toBeNull();
    expect(await getBotImportState(jobId)).toBeNull();
    expect(await addRecipeToCurrentShoppingListForBot(ownerId, recipeId)).toBeNull();
  });
});

describe("getBotImportState", () => {
  it("reports queued/running and a failed or blocked import with its error", async () => {
    const ownerId = await createUser();

    const queued = await createJob(ownerId, { status: "QUEUED" });
    expect(await getBotImportState(queued)).toEqual({ status: "queued" });

    const running = await createJob(ownerId, { status: "RUNNING" });
    expect(await getBotImportState(running)).toEqual({ status: "running" });

    const failed = await createJob(ownerId, {
      status: "FAILED",
      errorCode: "RECIPE_NOT_FOUND",
      errorMessage: "לא נמצא מתכון",
    });
    expect(await getBotImportState(failed)).toEqual({
      status: "failed",
      errorCode: "RECIPE_NOT_FOUND",
      errorMessage: "לא נמצא מתכון",
    });

    const blocked = await createJob(ownerId, {
      status: "BLOCKED",
      errorCode: "CAPTION_UNAVAILABLE",
      errorMessage: "חסום",
    });
    expect(await getBotImportState(blocked)).toEqual({
      status: "blocked",
      errorCode: "CAPTION_UNAVAILABLE",
      errorMessage: "חסום",
    });

    expect(await getBotImportState("missing-job")).toBeNull();
  });

  it("enforces the optional owner scope on pending/failed jobs", async () => {
    const ownerId = await createUser();
    const otherId = await createUser("other");
    const queued = await createJob(ownerId, { status: "QUEUED" });

    expect(await getBotImportState(queued, ownerId)).toEqual({ status: "queued" });
    expect(await getBotImportState(queued, otherId)).toBeNull();
  });
});

describe("addRecipeToCurrentShoppingListForBot", () => {
  it("creates a shopping list on demand and merges later calls without doubling", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", {
      ingredients: [
        { name: "קמח", quantity: "2", unit: "כוס" },
        { name: "סוכר", quantity: "1", unit: "כוס" },
      ],
    });

    const first = await addRecipeToCurrentShoppingListForBot(ownerId, recipeId);
    expect(first).toMatchObject({
      recipeId,
      createdList: true,
      added: 2,
      skipped: 0,
    });
    expect(first?.list).not.toBeNull();

    const list = await getShoppingList(ownerId, first?.list?.id ?? "");
    expect(list?.totalCount).toBe(2);

    const second = await addRecipeToCurrentShoppingListForBot(ownerId, recipeId);
    expect(second).toMatchObject({
      createdList: false,
      added: 0,
      skipped: 2,
      list: { id: first?.list?.id },
    });

    const otherRecipe = await createRecipe(ownerId, "מרק", {
      ingredients: [{ name: "גזר", quantity: "3", unit: "יחידה" }],
    });
    const third = await addRecipeToCurrentShoppingListForBot(ownerId, otherRecipe);
    expect(third).toMatchObject({ createdList: false, added: 1, skipped: 0 });
    expect(third?.list?.id).toBe(first?.list?.id);
    expect((await getShoppingList(ownerId, first?.list?.id ?? ""))?.totalCount).toBe(3);
  });

  it("adds to the most recently changed list when the user has several", async () => {
    const ownerId = await createUser();
    const recipeId = await createRecipe(ownerId, "עוגה", {
      ingredients: [{ name: "קמח" }],
    });
    const firstList = await createShoppingList(ownerId, "ראשונה");
    const secondList = await createShoppingList(ownerId, "שנייה");
    await prisma.shoppingList.update({
      where: { id: firstList },
      data: { updatedAt: new Date("2026-12-01T10:00:00Z") },
    });
    await prisma.shoppingList.update({
      where: { id: secondList },
      data: { updatedAt: new Date("2026-12-02T10:00:00Z") },
    });

    const result = await addRecipeToCurrentShoppingListForBot(ownerId, recipeId);
    expect(result?.list?.id).toBe(secondList);
    expect(result?.createdList).toBe(false);
  });

  it("refuses recipes owned by someone else or in the trash", async () => {
    const ownerId = await createUser();
    const otherId = await createUser("other");
    const foreignRecipe = await createRecipe(otherId, "שלהם", {
      ingredients: [{ name: "סוכר" }],
    });
    const trashed = await createRecipe(ownerId, "בסל", {
      ingredients: [{ name: "מלח" }],
      deletedAt: new Date(),
    });

    expect(await addRecipeToCurrentShoppingListForBot(ownerId, foreignRecipe)).toBeNull();
    expect(await addRecipeToCurrentShoppingListForBot(ownerId, trashed)).toBeNull();
    expect(await addRecipeToCurrentShoppingListForBot(ownerId, "missing")).toBeNull();
  });

  it("does not leave behind a new empty list for a recipe with no ingredients", async () => {
    const ownerId = await createUser();
    const emptyRecipe = await createRecipe(ownerId, "ריק", { ingredients: [] });

    const result = await addRecipeToCurrentShoppingListForBot(ownerId, emptyRecipe);
    expect(result).toMatchObject({ list: null, createdList: false, added: 0, skipped: 0 });
    expect(await prisma.shoppingList.count({ where: { ownerId } })).toBe(0);
  });
});
