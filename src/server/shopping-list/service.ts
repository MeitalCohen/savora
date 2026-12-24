import type { Prisma } from "@/generated/prisma/client";

import { parseQuantity } from "@/lib/quantity";
import { prisma } from "@/server/db";

import type { ShoppingListItemFormValues } from "./schema";
import { MAX_RECIPES_PER_EXPORT } from "./schema";

/**
 * Shopping list domain service.
 *
 * Rules encoded here:
 * - every query is scoped by `ownerId` — a shopping list is as private as the recipes it came from;
 * - an owner can have many named lists; every list and item read/write is scoped to one of them;
 * - items are a snapshot: quantities, names, and recipe titles are copied when an item is added;
 * - adding recipes is idempotent inside the target list per (recipe, ingredient, amount), so
 *   merging into an existing list never doubles rows; the skipped count is reported to the UI;
 * - unknown quantities stay `null` and are rendered as the original wording, never invented.
 */

export type ShoppingListItemDto = {
  id: string;
  name: string;
  quantity: string | null;
  unit: string | null;
  originalQuantityText: string | null;
  notes: string | null;
  isOptional: boolean;
  isChecked: boolean;
  /** Live recipe id when the source recipe still exists. */
  recipeId: string | null;
  /** Live recipe title, or the snapshot taken when the recipe has since been deleted. */
  recipeTitle: string | null;
  createdAt: string;
};

export type ShoppingListGroupDto = {
  /** Stable React key: recipe id, snapshot title, or `general` for recipe-less items. */
  key: string;
  recipeId: string | null;
  recipeTitle: string | null;
  items: ShoppingListItemDto[];
  totalCount: number;
  remainingCount: number;
};

export type ShoppingListSummaryDto = {
  id: string;
  name: string;
  totalCount: number;
  checkedCount: number;
  remainingCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ShoppingListDto = ShoppingListSummaryDto & {
  groups: ShoppingListGroupDto[];
};

export type ShoppingListRecipeOption = { id: string; title: string };

export type ShoppingListRecipePreview = {
  id: string;
  title: string;
  ingredientCount: number;
  sourceUrl: string | null;
  sourcePlatform: string | null;
};

export type AddRecipeIngredientsResult = {
  /** New items created. */
  added: number;
  /** Items that were already on the list and were therefore not duplicated. */
  skipped: number;
  /** Distinct recipes that contributed at least one new item. */
  recipes: number;
};

export type AddIngredientToShoppingListResult = {
  /** False when the same ingredient (same recipe and amount) was already on the list. */
  added: boolean;
  skipped: boolean;
  ingredientName: string;
  recipeTitle: string;
};

const GENERAL_GROUP_KEY = "general";

const itemInclude = {
  recipe: { select: { id: true, title: true } },
} satisfies Prisma.ShoppingListItemInclude;

type ItemRow = Prisma.ShoppingListItemGetPayload<{ include: typeof itemInclude }>;

/** Lists with their item state, for the index view. One query, counts derived in memory. */
export async function listShoppingLists(ownerId: string): Promise<ShoppingListSummaryDto[]> {
  const rows = await prisma.shoppingList.findMany({
    where: { ownerId },
    select: {
      id: true,
      name: true,
      createdAt: true,
      updatedAt: true,
      items: { select: { isChecked: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows.map(toSummary);
}

export async function getShoppingList(
  ownerId: string,
  listId: string,
): Promise<ShoppingListDto | null> {
  const row = await prisma.shoppingList.findFirst({
    where: { id: listId, ownerId },
    include: {
      items: {
        include: itemInclude,
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!row) return null;

  const items = row.items.map(toItemDto);

  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...summarize(items),
    groups: buildGroups(items),
  };
}

/** The user's current list for bot flows: the most recently changed one. */
export async function getCurrentShoppingList(
  ownerId: string,
): Promise<{ id: string; name: string } | null> {
  return prisma.shoppingList.findFirst({
    where: { ownerId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true },
  });
}

export async function createShoppingList(ownerId: string, name: string): Promise<string> {
  const list = await prisma.shoppingList.create({
    data: { ownerId, name: name.trim() },
    select: { id: true },
  });

  return list.id;
}

export async function renameShoppingList(
  ownerId: string,
  listId: string,
  name: string,
): Promise<boolean> {
  const result = await prisma.shoppingList.updateMany({
    where: { id: listId, ownerId },
    data: { name: name.trim() },
  });
  return result.count > 0;
}

/** Removing a list removes its items (cascade) but never the recipes they came from. */
export async function deleteShoppingList(ownerId: string, listId: string): Promise<boolean> {
  const result = await prisma.shoppingList.deleteMany({ where: { id: listId, ownerId } });
  return result.count > 0;
}

/** Count for the nav badge: what is still left to buy across every list. */
export async function countOpenShoppingListItems(ownerId: string): Promise<number> {
  return prisma.shoppingListItem.count({ where: { ownerId, isChecked: false } });
}

export async function listShoppingListRecipeOptions(
  ownerId: string,
): Promise<ShoppingListRecipeOption[]> {
  const recipes = await prisma.recipe.findMany({
    where: { ownerId, deletedAt: null },
    select: { id: true, title: true },
  });

  return recipes.sort((a, b) => a.title.localeCompare(b.title, "he"));
}

/**
 * Owner-scoped preview of recipes selected from the library. Preserves the order of the requested
 * ids, ignores missing/trashed/archived/foreign ids, and returns only the fields the add page shows.
 */
export async function listShoppingListRecipePreviews(
  ownerId: string,
  recipeIds: string[],
): Promise<ShoppingListRecipePreview[]> {
  const ids = [...new Set(recipeIds.map((id) => id.trim()).filter((id) => id !== ""))].slice(
    0,
    MAX_RECIPES_PER_EXPORT,
  );
  if (ids.length === 0) return [];

  const rows = await prisma.recipe.findMany({
    where: {
      ownerId,
      id: { in: ids },
      deletedAt: null,
      status: { not: "ARCHIVED" },
    },
    select: {
      id: true,
      title: true,
      _count: { select: { ingredients: true } },
      sources: {
        select: { sourceUrl: true, platform: true },
        orderBy: { retrievedAt: "desc" },
        take: 1,
      },
    },
  });

  const byId = new Map(rows.map((row) => [row.id, row]));

  return ids
    .map((id) => byId.get(id))
    .filter((row): row is (typeof rows)[number] => row !== undefined)
    .map((row) => ({
      id: row.id,
      title: row.title,
      ingredientCount: row._count.ingredients,
      sourceUrl: row.sources[0]?.sourceUrl ?? null,
      sourcePlatform: row.sources[0]?.platform ?? null,
    }));
}

/**
 * Copies the ingredients of the given recipes into one list.
 *
 * Recipes the caller does not own (or that are in the trash) are ignored, and an unknown list id
 * is rejected, because authorization is data scoping, not a trusted client-supplied id.
 *
 * Merging into a list skips rows that are already there — same recipe, ingredient, unit, and
 * amount — so re-exporting a recipe or adding a week's recipes twice never doubles the list.
 */
export async function addRecipesToShoppingList(
  ownerId: string,
  listId: string,
  recipeIds: string[],
): Promise<AddRecipeIngredientsResult> {
  const ids = [...new Set(recipeIds.map((id) => id.trim()).filter((id) => id !== ""))].slice(
    0,
    MAX_RECIPES_PER_EXPORT,
  );

  await requireOwnedList(ownerId, listId);
  if (ids.length === 0) return { added: 0, skipped: 0, recipes: 0 };

  const found = await prisma.recipe.findMany({
    where: { id: { in: ids }, ownerId, deletedAt: null },
    select: {
      id: true,
      title: true,
      ingredients: {
        orderBy: { position: "asc" },
        select: {
          name: true,
          quantity: true,
          unit: true,
          originalQuantityText: true,
          notes: true,
          isOptional: true,
        },
      },
    },
  });

  // Keep the order in which the cards were selected, not the database's arbitrary order.
  const byId = new Map(found.map((recipe) => [recipe.id, recipe]));
  const recipes = ids
    .map((id) => byId.get(id))
    .filter((recipe): recipe is (typeof found)[number] => recipe !== undefined);

  if (recipes.length === 0) return { added: 0, skipped: 0, recipes: 0 };

  // Dedupe against this list only: the same ingredient may legitimately exist on another list.
  const existing = await prisma.shoppingListItem.findMany({
    where: { listId, recipeId: { in: recipes.map((recipe) => recipe.id) } },
    select: {
      recipeId: true,
      name: true,
      quantity: true,
      unit: true,
      originalQuantityText: true,
    },
  });

  const seen = new Set(
    existing.map((row) =>
      dedupeKey(
        row.recipeId,
        row.name,
        row.unit,
        row.quantity?.toString() ?? null,
        row.originalQuantityText,
      ),
    ),
  );

  const highest = await prisma.shoppingListItem.aggregate({
    where: { listId },
    _max: { position: true },
  });

  let position = (highest._max.position ?? 0) + 1;
  let skipped = 0;
  const data: Prisma.ShoppingListItemCreateManyInput[] = [];

  for (const recipe of recipes) {
    for (const ingredient of recipe.ingredients) {
      const key = dedupeKey(
        recipe.id,
        ingredient.name,
        ingredient.unit,
        ingredient.quantity?.toString() ?? null,
        ingredient.originalQuantityText,
      );

      if (seen.has(key)) {
        skipped += 1;
        continue;
      }

      seen.add(key);
      data.push({
        ownerId,
        listId,
        recipeId: recipe.id,
        recipeTitle: recipe.title,
        position: position++,
        name: ingredient.name,
        quantity: ingredient.quantity?.toString() ?? null,
        unit: ingredient.unit,
        originalQuantityText: ingredient.originalQuantityText,
        notes: ingredient.notes,
        isOptional: ingredient.isOptional,
      });
    }
  }

  if (data.length > 0) {
    await prisma.shoppingListItem.createMany({ data });
    await touchList(listId);
  }

  return {
    added: data.length,
    skipped,
    recipes: new Set(data.map((row) => row.recipeId)).size,
  };
}

/**
 * Copies a single ingredient of a recipe into a list (the per-ingredient "add" button on the
 * recipe page).
 *
 * Same snapshot and merge rules as `addRecipesToShoppingList`: the ingredient must belong to a
 * recipe the caller owns and that is not in the trash, and adding it twice to the same list is a
 * no-op that reports `skipped` instead of duplicating the row.
 */
export async function addIngredientToShoppingList(
  ownerId: string,
  listId: string,
  recipeId: string,
  ingredientId: string,
): Promise<AddIngredientToShoppingListResult | null> {
  await requireOwnedList(ownerId, listId);

  const ingredient = await prisma.ingredient.findFirst({
    where: {
      id: ingredientId,
      recipeId,
      recipe: { ownerId, deletedAt: null },
    },
    select: {
      name: true,
      quantity: true,
      unit: true,
      originalQuantityText: true,
      notes: true,
      isOptional: true,
      recipe: { select: { id: true, title: true } },
    },
  });

  if (!ingredient) return null;

  const key = dedupeKey(
    ingredient.recipe.id,
    ingredient.name,
    ingredient.unit,
    ingredient.quantity?.toString() ?? null,
    ingredient.originalQuantityText,
  );

  const existing = await prisma.shoppingListItem.findMany({
    where: { listId, recipeId: ingredient.recipe.id },
    select: {
      name: true,
      quantity: true,
      unit: true,
      originalQuantityText: true,
    },
  });

  const alreadyThere = existing.some(
    (row) =>
      dedupeKey(
        ingredient.recipe.id,
        row.name,
        row.unit,
        row.quantity?.toString() ?? null,
        row.originalQuantityText,
      ) === key,
  );

  if (alreadyThere) {
    return {
      added: false,
      skipped: true,
      ingredientName: ingredient.name,
      recipeTitle: ingredient.recipe.title,
    };
  }

  const highest = await prisma.shoppingListItem.aggregate({
    where: { listId },
    _max: { position: true },
  });

  await prisma.shoppingListItem.create({
    data: {
      ownerId,
      listId,
      recipeId: ingredient.recipe.id,
      recipeTitle: ingredient.recipe.title,
      position: (highest._max.position ?? 0) + 1,
      name: ingredient.name,
      quantity: ingredient.quantity?.toString() ?? null,
      unit: ingredient.unit,
      originalQuantityText: ingredient.originalQuantityText,
      notes: ingredient.notes,
      isOptional: ingredient.isOptional,
    },
  });

  await touchList(listId);

  return {
    added: true,
    skipped: false,
    ingredientName: ingredient.name,
    recipeTitle: ingredient.recipe.title,
  };
}

/** Adds a manually typed item, optionally attributed to one of the owner's recipes. */
export async function addManualShoppingListItem(
  ownerId: string,
  listId: string,
  values: ShoppingListItemFormValues,
): Promise<string> {
  await requireOwnedList(ownerId, listId);

  let recipeId: string | null = null;
  let recipeTitle: string | null = null;

  if (values.recipeId !== "") {
    const recipe = await prisma.recipe.findFirst({
      where: { id: values.recipeId, ownerId, deletedAt: null },
      select: { id: true, title: true },
    });

    if (!recipe) throw new Error("RECIPE_NOT_FOUND");
    recipeId = recipe.id;
    recipeTitle = recipe.title;
  }

  const quantity = parseQuantity(values.quantity);
  const highest = await prisma.shoppingListItem.aggregate({
    where: { listId },
    _max: { position: true },
  });

  const item = await prisma.shoppingListItem.create({
    data: {
      ownerId,
      listId,
      recipeId,
      recipeTitle,
      position: (highest._max.position ?? 0) + 1,
      name: values.name,
      quantity: quantity.quantity === null ? null : quantity.quantity.toString(),
      unit: values.unit === "" ? null : values.unit,
      originalQuantityText: quantity.originalQuantityText,
    },
    select: { id: true },
  });

  await touchList(listId);
  return item.id;
}

/** Bought / not bought. Owner-scoped, so toggling someone else's item is a no-op. */
export async function setShoppingListItemChecked(
  ownerId: string,
  id: string,
  isChecked: boolean,
): Promise<boolean> {
  const result = await prisma.shoppingListItem.updateMany({
    where: { id, ownerId },
    data: { isChecked },
  });
  return result.count > 0;
}

export async function removeShoppingListItem(ownerId: string, id: string): Promise<boolean> {
  const result = await prisma.shoppingListItem.deleteMany({ where: { id, ownerId } });
  return result.count > 0;
}

/** Removes everything already bought from one list, keeping the rest intact. */
export async function clearCheckedShoppingListItems(
  ownerId: string,
  listId: string,
): Promise<number> {
  const result = await prisma.shoppingListItem.deleteMany({
    where: { listId, ownerId, isChecked: true },
  });

  if (result.count > 0) await touchList(listId);
  return result.count;
}

/** Empties one list. The list itself (and its name) stays. */
export async function clearShoppingList(ownerId: string, listId: string): Promise<number> {
  const result = await prisma.shoppingListItem.deleteMany({ where: { listId, ownerId } });
  if (result.count > 0) await touchList(listId);
  return result.count;
}

async function requireOwnedList(ownerId: string, listId: string): Promise<void> {
  const list = await prisma.shoppingList.findFirst({
    where: { id: listId, ownerId },
    select: { id: true },
  });

  if (!list) throw new Error("SHOPPING_LIST_NOT_FOUND");
}

/** Bumps the list's `updatedAt` so the index can reflect recent activity. */
async function touchList(listId: string): Promise<void> {
  await prisma.shoppingList.update({ where: { id: listId }, data: { updatedAt: new Date() } });
}

function toSummary(row: {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  items: { isChecked: boolean }[];
}): ShoppingListSummaryDto {
  const totalCount = row.items.length;
  const remainingCount = row.items.filter((item) => !item.isChecked).length;

  return {
    id: row.id,
    name: row.name,
    totalCount,
    checkedCount: totalCount - remainingCount,
    remainingCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function summarize(items: ShoppingListItemDto[]): {
  totalCount: number;
  checkedCount: number;
  remainingCount: number;
} {
  const remainingCount = items.filter((item) => !item.isChecked).length;

  return {
    totalCount: items.length,
    checkedCount: items.length - remainingCount,
    remainingCount,
  };
}

function buildGroups(items: ShoppingListItemDto[]): ShoppingListGroupDto[] {
  const groups = new Map<string, ShoppingListGroupDto>();

  for (const item of items) {
    const key = groupKeyFor(item);

    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        recipeId: item.recipeId,
        recipeTitle: item.recipeTitle,
        items: [],
        totalCount: 0,
        remainingCount: 0,
      };
      groups.set(key, group);
    }

    group.items.push(item);
    group.totalCount += 1;
    if (!item.isChecked) group.remainingCount += 1;
  }

  // Bought items sink to the bottom of their recipe group; the sort is stable, so insertion order
  // is preserved inside each half.
  for (const group of groups.values()) {
    group.items.sort((a, b) => Number(a.isChecked) - Number(b.isChecked));
  }

  return [...groups.values()];
}

function toItemDto(row: ItemRow): ShoppingListItemDto {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity?.toString() ?? null,
    unit: row.unit,
    originalQuantityText: row.originalQuantityText,
    notes: row.notes,
    isOptional: row.isOptional,
    isChecked: row.isChecked,
    // The live recipe wins (renames stay in sync); the snapshot covers deleted recipes.
    recipeId: row.recipe?.id ?? null,
    recipeTitle: row.recipe?.title ?? row.recipeTitle,
    createdAt: row.createdAt.toISOString(),
  };
}

function groupKeyFor(item: ShoppingListItemDto): string {
  if (item.recipeId) return item.recipeId;
  if (item.recipeTitle) return `title:${item.recipeTitle}`;
  return GENERAL_GROUP_KEY;
}

/**
 * Identity of an ingredient inside one recipe. Two quantities of the same ingredient ("2 כוסות
 * קמח" for the dough and "1 כוס קמח" for the topping) are different items and both stay.
 */
function dedupeKey(
  recipeId: string | null,
  name: string,
  unit: string | null,
  quantity: string | null,
  originalQuantityText: string | null,
): string {
  return [
    recipeId ?? "",
    name.trim().toLocaleLowerCase(),
    unit?.trim().toLocaleLowerCase() ?? "",
    quantity ?? "",
    originalQuantityText?.trim() ?? "",
  ].join("\u0000");
}
