import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  addIngredientToShoppingList,
  addManualShoppingListItem,
  addRecipesToShoppingList,
  clearCheckedShoppingListItems,
  clearShoppingList,
  countOpenShoppingListItems,
  createShoppingList,
  deleteShoppingList,
  getShoppingList,
  listShoppingListRecipeOptions,
  listShoppingListRecipePreviews,
  listShoppingLists,
  removeShoppingListItem,
  renameShoppingList,
  setShoppingListItemChecked,
} from "./service";

async function resetDatabase(): Promise<void> {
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

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

type IngredientFixture = {
  name: string;
  quantity?: string;
  unit?: string;
  originalQuantityText?: string;
  notes?: string;
  isOptional?: boolean;
};

async function createRecipe(
  ownerId: string,
  title: string,
  ingredients: IngredientFixture[],
  deletedAt: Date | null = null,
): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: "READY",
      deletedAt,
      ingredients: {
        create: ingredients.map((ingredient, index) => ({
          position: index,
          name: ingredient.name,
          quantity: ingredient.quantity ?? null,
          unit: ingredient.unit ?? null,
          originalQuantityText: ingredient.originalQuantityText ?? null,
          notes: ingredient.notes ?? null,
          isOptional: ingredient.isOptional ?? false,
        })),
      },
    },
    select: { id: true },
  });

  return recipe.id;
}

/** Creates a list, optionally back-dating it so ordering tests are deterministic. */
async function createList(ownerId: string, name: string, createdAt?: Date): Promise<string> {
  const listId = await createShoppingList(ownerId, name);
  if (createdAt) {
    await prisma.shoppingList.update({ where: { id: listId }, data: { createdAt } });
  }
  return listId;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("shopping lists", () => {
  it("creates, renames, lists, and deletes a named list", async () => {
    const ownerId = await createUser("meital");
    const older = await createList(ownerId, "  קניות לשבוע  ", new Date("2026-12-01T10:00:00Z"));
    const newer = await createList(ownerId, "מסיבה", new Date("2026-12-02T10:00:00Z"));

    const lists = await listShoppingLists(ownerId);
    expect(lists.map((list) => list.name)).toEqual(["מסיבה", "קניות לשבוע"]);
    expect(lists.map((list) => list.id)).toEqual([newer, older]);
    expect(lists[0]).toMatchObject({ totalCount: 0, checkedCount: 0, remainingCount: 0 });

    expect(await renameShoppingList(ownerId, older, "  קניות לשבוע הבא  ")).toBe(true);
    expect((await listShoppingLists(ownerId))[1].name).toBe("קניות לשבוע הבא");

    expect(await deleteShoppingList(ownerId, newer)).toBe(true);
    expect((await listShoppingLists(ownerId)).map((list) => list.id)).toEqual([older]);
  });

  it("deleting a list removes its items but not the recipes", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);

    expect(await deleteShoppingList(ownerId, listId)).toBe(true);

    expect(await getShoppingList(ownerId, listId)).toBeNull();
    expect(await prisma.recipe.count({ where: { id: recipeId } })).toBe(1);
    expect(await prisma.ingredient.count({ where: { recipeId } })).toBe(1);
  });

  it("scopes every list operation to its owner", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const listId = await createList(ownerId, "שלי");

    expect(await getShoppingList(otherId, listId)).toBeNull();
    expect(await listShoppingLists(otherId)).toEqual([]);
    expect(await renameShoppingList(otherId, listId, "גנוב")).toBe(false);
    expect(await deleteShoppingList(otherId, listId)).toBe(false);
    expect((await listShoppingLists(ownerId))[0].name).toBe("שלי");
  });
});

describe("addRecipesToShoppingList", () => {
  it("copies ingredients into a list with their amount, notes, and recipe attribution", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגת תפוזים", [
      { name: "קמח", quantity: "2", unit: "כוס" },
      { name: "שמן", quantity: "0.5", unit: "כוס", notes: "לא זית" },
      { name: "מלח", originalQuantityText: "קורט", isOptional: true },
    ]);

    const result = await addRecipesToShoppingList(ownerId, listId, [recipeId]);

    expect(result).toEqual({ added: 3, skipped: 0, recipes: 1 });

    const list = await getShoppingList(ownerId, listId);
    expect(list).not.toBeNull();
    expect(list!.totalCount).toBe(3);
    expect(list!.remainingCount).toBe(3);
    expect(list!.groups).toHaveLength(1);

    const [group] = list!.groups;
    expect(group.recipeId).toBe(recipeId);
    expect(group.recipeTitle).toBe("עוגת תפוזים");
    expect(group.items.map((item) => item.name)).toEqual(["קמח", "שמן", "מלח"]);
    expect(group.items[0]).toMatchObject({ quantity: "2", unit: "כוס", isChecked: false });
    expect(group.items[1]).toMatchObject({ notes: "לא זית" });
    expect(group.items[2]).toMatchObject({
      quantity: null,
      originalQuantityText: "קורט",
      isOptional: true,
    });
  });

  it("keeps the selection order and groups items per recipe", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const cake = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }]);
    const soup = await createRecipe(ownerId, "מרק", [{ name: "גזר" }, { name: "בצל" }]);

    const result = await addRecipesToShoppingList(ownerId, listId, [soup, cake]);

    expect(result).toMatchObject({ added: 3, recipes: 2 });

    const list = await getShoppingList(ownerId, listId);
    expect(list!.groups.map((group) => group.recipeTitle)).toEqual(["מרק", "עוגה"]);
    expect(list!.groups[0].items.map((item) => item.name)).toEqual(["גזר", "בצל"]);
  });

  it("merges into an existing list without doubling items", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח", quantity: "2", unit: "כוס" },
      { name: "קמח", quantity: "1", unit: "כוס" },
    ]);

    expect(await addRecipesToShoppingList(ownerId, listId, [recipeId])).toEqual({
      added: 2,
      skipped: 0,
      recipes: 1,
    });

    // Exporting the same recipe into the same list is a merge: nothing is doubled.
    expect(await addRecipesToShoppingList(ownerId, listId, [recipeId])).toEqual({
      added: 0,
      skipped: 2,
      recipes: 0,
    });

    const list = await getShoppingList(ownerId, listId);
    expect(list!.totalCount).toBe(2);
  });

  it("keeps a genuine second amount of the same ingredient", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח", quantity: "2", unit: "כוס" },
      { name: "קמח", quantity: "1", unit: "כוס" },
    ]);

    await addRecipesToShoppingList(ownerId, listId, [recipeId]);
    expect((await getShoppingList(ownerId, listId))!.totalCount).toBe(2);
  });

  it("keeps the same ingredient from different recipes as separate attributed rows", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const cake = await createRecipe(ownerId, "עוגה", [{ name: "מלח", quantity: "1", unit: "כפית" }]);
    const soup = await createRecipe(ownerId, "מרק", [{ name: "מלח", quantity: "1", unit: "כפית" }]);

    await addRecipesToShoppingList(ownerId, listId, [cake]);
    const result = await addRecipesToShoppingList(ownerId, listId, [soup]);

    expect(result).toEqual({ added: 1, skipped: 0, recipes: 1 });

    const list = await getShoppingList(ownerId, listId);
    expect(list!.totalCount).toBe(2);
    expect(list!.groups.map((group) => group.recipeTitle)).toEqual(["עוגה", "מרק"]);
  });

  it("keeps lists independent: the same recipe can be exported into two lists", async () => {
    const ownerId = await createUser("meital");
    const weekly = await createList(ownerId, "שבוע");
    const party = await createList(ownerId, "מסיבה");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }]);

    expect(await addRecipesToShoppingList(ownerId, weekly, [recipeId])).toMatchObject({ added: 1 });
    expect(await addRecipesToShoppingList(ownerId, party, [recipeId])).toMatchObject({ added: 1 });

    expect((await getShoppingList(ownerId, weekly))!.totalCount).toBe(1);
    expect((await getShoppingList(ownerId, party))!.totalCount).toBe(1);
  });

  it("ignores recipes owned by someone else, trashed recipes, and unknown ids", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const listId = await createList(ownerId, "קניות");
    const ownRecipe = await createRecipe(ownerId, "שלי", [{ name: "קמח" }]);
    const foreignRecipe = await createRecipe(otherId, "שלהם", [{ name: "סוכר" }]);
    const trashedRecipe = await createRecipe(ownerId, "בסל", [{ name: "מלח" }], new Date());

    const result = await addRecipesToShoppingList(ownerId, listId, [
      foreignRecipe,
      trashedRecipe,
      "does-not-exist",
      ownRecipe,
    ]);

    expect(result).toEqual({ added: 1, skipped: 0, recipes: 1 });
    const list = await getShoppingList(ownerId, listId);
    expect(list!.groups).toHaveLength(1);
    expect(list!.groups[0].recipeTitle).toBe("שלי");
  });

  it("rejects an unknown or foreign list", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const foreignList = await createList(otherId, "שלהם");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }]);

    await expect(
      addRecipesToShoppingList(ownerId, "missing-list", [recipeId]),
    ).rejects.toThrow("SHOPPING_LIST_NOT_FOUND");
    await expect(
      addRecipesToShoppingList(ownerId, foreignList, [recipeId]),
    ).rejects.toThrow("SHOPPING_LIST_NOT_FOUND");

    expect(await prisma.shoppingListItem.count()).toBe(0);
  });

  it("adds nothing for a recipe without ingredients", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "ריק", []);

    expect(await addRecipesToShoppingList(ownerId, listId, [recipeId])).toEqual({
      added: 0,
      skipped: 0,
      recipes: 0,
    });
    expect((await getShoppingList(ownerId, listId))!.groups).toHaveLength(0);
  });
});

describe("addIngredientToShoppingList", () => {
  it("copies one ingredient with its amount, notes, and recipe attribution", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח", quantity: "2", unit: "כוסות", notes: "מנופה" },
      { name: "סוכר", quantity: "1", unit: "כוס" },
    ]);
    const flour = await prisma.ingredient.findFirstOrThrow({
      where: { recipeId, name: "קמח" },
    });

    expect(await addIngredientToShoppingList(ownerId, listId, recipeId, flour.id)).toEqual({
      added: true,
      skipped: false,
      ingredientName: "קמח",
      recipeTitle: "עוגה",
    });

    const list = await getShoppingList(ownerId, listId);
    expect(list?.groups).toHaveLength(1);
    expect(list?.groups[0]).toMatchObject({
      recipeId,
      recipeTitle: "עוגה",
      totalCount: 1,
    });
    expect(list?.groups[0].items[0]).toMatchObject({
      name: "קמח",
      quantity: "2",
      unit: "כוסות",
      notes: "מנופה",
    });
  });

  it("skips an ingredient that is already on the list", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח", quantity: "2" }]);
    const flour = await prisma.ingredient.findFirstOrThrow({ where: { recipeId } });

    await addIngredientToShoppingList(ownerId, listId, recipeId, flour.id);
    expect(await addIngredientToShoppingList(ownerId, listId, recipeId, flour.id)).toEqual({
      added: false,
      skipped: true,
      ingredientName: "קמח",
      recipeTitle: "עוגה",
    });
    expect((await getShoppingList(ownerId, listId))?.totalCount).toBe(1);

    // The same dedupe as a whole-recipe export: exporting the recipe later adds nothing.
    expect(await addRecipesToShoppingList(ownerId, listId, [recipeId])).toEqual({
      added: 0,
      skipped: 1,
      recipes: 0,
    });
  });

  it("keeps a second amount of the same ingredient as its own row", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח", quantity: "2" },
      { name: "קמח", quantity: "1" },
    ]);
    const ingredients = await prisma.ingredient.findMany({ where: { recipeId } });

    await addIngredientToShoppingList(ownerId, listId, recipeId, ingredients[0].id);
    await addIngredientToShoppingList(ownerId, listId, recipeId, ingredients[1].id);

    expect((await getShoppingList(ownerId, listId))?.totalCount).toBe(2);
  });

  it("ignores foreign recipes, trashed recipes, mismatched ingredient ids, and foreign lists", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const listId = await createList(ownerId, "קניות");
    const foreignList = await createList(strangerId, "זרה");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }]);
    const otherRecipeId = await createRecipe(ownerId, "לחם", [{ name: "מים" }]);
    const flour = await prisma.ingredient.findFirstOrThrow({ where: { recipeId } });
    const trashedRecipeId = await createRecipe(
      ownerId,
      "ישן",
      [{ name: "סוכר" }],
      new Date(),
    );
    const sugar = await prisma.ingredient.findFirstOrThrow({
      where: { recipeId: trashedRecipeId },
    });

    // A recipe the list owner does not own is not copied.
    expect(await addIngredientToShoppingList(strangerId, foreignList, recipeId, flour.id)).toBeNull();
    // Ingredient of recipe A cannot be claimed through recipe B.
    expect(await addIngredientToShoppingList(ownerId, listId, otherRecipeId, flour.id)).toBeNull();
    // Trashed recipes are not exportable.
    expect(await addIngredientToShoppingList(ownerId, listId, trashedRecipeId, sugar.id)).toBeNull();
    // A foreign list is rejected outright.
    await expect(
      addIngredientToShoppingList(ownerId, foreignList, recipeId, flour.id),
    ).rejects.toThrow("SHOPPING_LIST_NOT_FOUND");

    expect(await prisma.shoppingListItem.count()).toBe(0);
  });
});

describe("addManualShoppingListItem", () => {
  it("adds a general item to a specific list without inventing a recipe", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");

    await addManualShoppingListItem(ownerId, listId, {
      name: "חלב",
      quantity: "1",
      unit: "ליטר",
      recipeId: "",
    });

    const list = await getShoppingList(ownerId, listId);
    expect(list!.groups).toHaveLength(1);
    expect(list!.groups[0].key).toBe("general");
    expect(list!.groups[0].recipeId).toBeNull();
    expect(list!.groups[0].recipeTitle).toBeNull();
    expect(list!.groups[0].items[0]).toMatchObject({ name: "חלב", quantity: "1", unit: "ליטר" });
  });

  it("attributes an item to one of the owner's recipes and keeps the original wording", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגת תפוזים", []);

    await addManualShoppingListItem(ownerId, listId, {
      name: "תפוזים",
      quantity: "1/2",
      unit: "קילו",
      recipeId,
    });

    const [group] = (await getShoppingList(ownerId, listId))!.groups;
    expect(group.recipeTitle).toBe("עוגת תפוזים");
    expect(group.recipeId).toBe(recipeId);
    expect(group.items[0]).toMatchObject({
      quantity: "0.5",
      originalQuantityText: "1/2",
      unit: "קילו",
    });
  });

  it("refuses a recipe that does not belong to the owner", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const listId = await createList(ownerId, "קניות");
    const foreignRecipe = await createRecipe(otherId, "שלהם", []);

    await expect(
      addManualShoppingListItem(ownerId, listId, {
        name: "סוכר",
        quantity: "",
        unit: "",
        recipeId: foreignRecipe,
      }),
    ).rejects.toThrow("RECIPE_NOT_FOUND");

    expect((await getShoppingList(ownerId, listId))!.groups).toHaveLength(0);
  });

  it("refuses an unknown or foreign list", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const foreignList = await createList(otherId, "שלהם");

    await expect(
      addManualShoppingListItem(ownerId, foreignList, {
        name: "סוכר",
        quantity: "",
        unit: "",
        recipeId: "",
      }),
    ).rejects.toThrow("SHOPPING_LIST_NOT_FOUND");
  });
});

describe("checking items off", () => {
  it("sorts bought items to the bottom, keeps the counts honest, and scopes to the list", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const otherListId = await createList(ownerId, "מסיבה");
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח" },
      { name: "סוכר" },
      { name: "ביצים" },
    ]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);
    await addRecipesToShoppingList(ownerId, otherListId, [recipeId]);

    const list = await getShoppingList(ownerId, listId);
    const sugar = list!.groups[0].items.find((item) => item.name === "סוכר");
    expect(sugar).toBeDefined();

    expect(await setShoppingListItemChecked(ownerId, sugar!.id, true)).toBe(true);

    const after = await getShoppingList(ownerId, listId);
    expect(after!.checkedCount).toBe(1);
    expect(after!.remainingCount).toBe(2);
    expect(after!.groups[0].items.map((item) => item.name)).toEqual(["קמח", "ביצים", "סוכר"]);
    expect(after!.groups[0].remainingCount).toBe(2);

    // The other list is untouched, but the nav badge counts both lists.
    expect((await getShoppingList(ownerId, otherListId))!.remainingCount).toBe(3);
    expect(await countOpenShoppingListItems(ownerId)).toBe(5);

    expect(await setShoppingListItemChecked(ownerId, sugar!.id, false)).toBe(true);
    expect(await countOpenShoppingListItems(ownerId)).toBe(6);
  });

  it("removes a single item", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }, { name: "סוכר" }]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);

    const [item] = (await getShoppingList(ownerId, listId))!.groups[0].items;
    expect(await removeShoppingListItem(ownerId, item.id)).toBe(true);

    const after = await getShoppingList(ownerId, listId);
    expect(after!.totalCount).toBe(1);
    expect(after!.groups[0].items[0].name).toBe("סוכר");
  });

  it("clears bought items only from the chosen list, then that list entirely", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const otherListId = await createList(ownerId, "מסיבה");
    const recipeId = await createRecipe(ownerId, "עוגה", [
      { name: "קמח" },
      { name: "סוכר" },
      { name: "ביצים" },
    ]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);
    await addRecipesToShoppingList(ownerId, otherListId, [recipeId]);

    const list = await getShoppingList(ownerId, listId);
    await setShoppingListItemChecked(ownerId, list!.groups[0].items[0].id, true);

    expect(await clearCheckedShoppingListItems(ownerId, listId)).toBe(1);
    expect((await getShoppingList(ownerId, listId))!.totalCount).toBe(2);
    expect((await getShoppingList(ownerId, otherListId))!.totalCount).toBe(3);

    expect(await clearShoppingList(ownerId, listId)).toBe(2);
    expect((await getShoppingList(ownerId, listId))!.totalCount).toBe(0);
    expect(await getShoppingList(ownerId, listId)).not.toBeNull();
  });
});

describe("ownership isolation for items", () => {
  it("does not let another user read or mutate items through a list", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }, { name: "סוכר" }]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);

    const [item] = (await getShoppingList(ownerId, listId))!.groups[0].items;

    expect(await setShoppingListItemChecked(otherId, item.id, true)).toBe(false);
    expect(await removeShoppingListItem(otherId, item.id)).toBe(false);
    expect(await clearCheckedShoppingListItems(otherId, listId)).toBe(0);
    expect(await clearShoppingList(otherId, listId)).toBe(0);

    const untouched = await getShoppingList(ownerId, listId);
    expect(untouched!.checkedCount).toBe(0);
    expect(untouched!.totalCount).toBe(2);
  });
});

describe("snapshot behavior", () => {
  it("keeps the recipe name after the recipe is deleted", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגת תפוזים", [{ name: "קמח" }]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);

    await prisma.recipe.delete({ where: { id: recipeId } });

    const [group] = (await getShoppingList(ownerId, listId))!.groups;
    expect(group.recipeId).toBeNull();
    expect(group.recipeTitle).toBe("עוגת תפוזים");
    expect(group.key).toBe("title:עוגת תפוזים");
    expect(group.items[0].name).toBe("קמח");
  });

  it("shows the current recipe name after a rename", async () => {
    const ownerId = await createUser("meital");
    const listId = await createList(ownerId, "קניות");
    const recipeId = await createRecipe(ownerId, "עוגה", [{ name: "קמח" }]);
    await addRecipesToShoppingList(ownerId, listId, [recipeId]);

    await prisma.recipe.update({ where: { id: recipeId }, data: { title: "עוגת שוקולד" } });

    const [group] = (await getShoppingList(ownerId, listId))!.groups;
    expect(group.recipeTitle).toBe("עוגת שוקולד");
  });
});

describe("listShoppingListRecipeOptions", () => {
  it("returns the owner's live recipes sorted by title, excluding the trash", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    await createRecipe(ownerId, "בבא גנוש", []);
    await createRecipe(ownerId, "אורז", []);
    await createRecipe(ownerId, "בסל", [], new Date());
    await createRecipe(otherId, "שלהם", []);

    const options = await listShoppingListRecipeOptions(ownerId);
    expect(options.map((option) => option.title)).toEqual(["אורז", "בבא גנוש"]);
  });
});

describe("listShoppingListRecipePreviews", () => {
  it("previews the selected recipes in request order with source and ingredient count", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("someone-else");
    const withSource = await createRecipe(ownerId, "חומוס", [{ name: "חומוס" }]);
    const plain = await createRecipe(ownerId, "אורז", []);
    const trashed = await createRecipe(ownerId, "בסל", [], new Date());
    const foreign = await createRecipe(otherId, "שלהם", []);

    await prisma.recipeSource.create({
      data: {
        recipeId: withSource,
        platform: "facebook.com",
        sourceUrl: "https://www.facebook.com/reel/1",
        sourceType: "VIDEO",
        accessStatus: "SUCCESS",
      },
    });

    const previews = await listShoppingListRecipePreviews(ownerId, [
      plain,
      "missing",
      withSource,
      trashed,
      foreign,
    ]);

    expect(previews).toEqual([
      {
        id: plain,
        title: "אורז",
        ingredientCount: 0,
        sourceUrl: null,
        sourcePlatform: null,
      },
      {
        id: withSource,
        title: "חומוס",
        ingredientCount: 1,
        sourceUrl: "https://www.facebook.com/reel/1",
        sourcePlatform: "facebook.com",
      },
    ]);
  });
});
