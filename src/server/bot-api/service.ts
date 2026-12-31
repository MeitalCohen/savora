import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import {
  createCategory,
  listCategories,
  listSharedCategories,
  type CategoryOptionDto,
} from "@/server/categories/service";
import { prisma } from "@/server/db";
import { getImportJobById } from "@/server/import/service";
import {
  recipeFormSchema,
  type CookingAttemptFormValues,
  type LibraryQuery,
  type RecipeFormValues,
} from "@/server/recipes/schema";
import { RecipeImageError } from "@/server/recipes/image";
import {
  addCookingAttempt,
  approveRecipe,
  getPublicRecipeById,
  getRecipe,
  listRecipesPage,
  recipeExistsForOwner,
  restoreRecipe,
  setRecipeFavorite,
  trashRecipe,
  updateRecipe,
  type RecipeCategoryRef,
  type RecipeDetailDto,
  type RecipeSummaryDto,
} from "@/server/recipes/service";
import type { ShoppingListItemFormValues } from "@/server/shopping-list/schema";
import {
  addManualShoppingListItem,
  addRecipesToShoppingList,
  clearCheckedShoppingListItems,
  clearShoppingList,
  createShoppingList,
  deleteShoppingList,
  getCurrentShoppingList,
  getShoppingList,
  listShoppingLists,
  removeShoppingListItem,
  renameShoppingList,
  setShoppingListItemChecked,
  type ShoppingListDto,
  type ShoppingListSummaryDto,
} from "@/server/shopping-list/service";

import type { BotRecipeUpdate } from "./schemas";

/**
 * Bot API operations.
 *
 * These wrappers keep the HTTP routes thin and testable: the API token is the trusted server-side
 * caller, `userId` names the owner whose data is being touched, and every lookup re-checks that
 * the recipe actually belongs to that owner.
 */

export type BotRecipeDetailDto = Omit<RecipeDetailDto, "category"> & {
  folder: RecipeCategoryRef | null;
};

export type BotRecipeSummaryDto = Omit<RecipeSummaryDto, "category"> & {
  folder: RecipeCategoryRef | null;
};

export type BotRecipeResponse = {
  recipe: BotRecipeDetailDto & { recipeUrl: string };
  links: { origin: string | null; recipe: string };
};

export type BotImportState =
  | { status: "queued" | "running" }
  | { status: "failed" | "blocked"; errorCode: string | null; errorMessage: string | null };

export type BotShoppingListResult = {
  recipeId: string;
  list: { id: string; name: string } | null;
  createdList: boolean;
  added: number;
  skipped: number;
};

export async function botUserExists(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  return user !== null;
}

/** A real, non-disabled owner: the bot API must not act for a revoked account. */
export async function botUserActive(userId: string): Promise<boolean> {
  const user = await prisma.user.findFirst({
    where: { id: userId, disabledAt: null },
    select: { id: true },
  });
  return user !== null;
}

/**
 * Public API naming: the product calls them folders. The database model and internal services
 * still call the same concept `category`; the bot surface never exposes that word.
 */
export function toBotRecipeSummary(recipe: RecipeSummaryDto): BotRecipeSummaryDto {
  const { category, ...rest } = recipe;
  return { ...rest, folder: category };
}

export function toBotRecipeDetail(recipe: RecipeDetailDto): BotRecipeDetailDto {
  const { category, ...rest } = recipe;
  return { ...rest, folder: category };
}

/**
 * Full recipe plus the two links a bot needs: where it came from and where it lives on the site.
 *
 * `origin` is the URL the import was submitted with when an import job exists (the URL the user
 * originally sent), otherwise the recipe's first recorded source URL.
 */
export async function getBotRecipe(
  recipeId: string,
  baseUrl: string,
  expectedOwnerId?: string,
): Promise<BotRecipeResponse | null> {
  const found = await getPublicRecipeById(recipeId);
  if (!found) return null;
  // Optional owner check: callers that know the user add `?userId=...` so one bot token cannot
  // read another owner's recipe by guessing an id. Existing callers that omit it keep working.
  if (expectedOwnerId && found.ownerId !== expectedOwnerId) return null;

  const job = await prisma.importJob.findFirst({
    where: { recipeId },
    orderBy: { createdAt: "asc" },
    select: { submittedUrl: true },
  });

  const origin = job?.submittedUrl ?? found.recipe.sources[0]?.sourceUrl ?? null;
  const recipeUrl = `${baseUrl}/recipes/${found.recipe.id}`;

  return {
    recipe: { ...toBotRecipeDetail(found.recipe), recipeUrl },
    links: { origin, recipe: recipeUrl },
  };
}

async function importJobBelongsToOwner(jobId: string, ownerId: string): Promise<boolean> {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, ownerId },
    select: { id: true },
  });
  return job !== null;
}

/** Status for a recipe id that does not exist yet because its import is still in flight. */
export async function getBotImportState(
  recipeId: string,
  expectedOwnerId?: string,
): Promise<BotImportState | null> {
  const job = await getImportJobById(recipeId);
  if (!job) return null;
  if (expectedOwnerId && !(await importJobBelongsToOwner(recipeId, expectedOwnerId))) return null;

  if (job.status === "QUEUED") return { status: "queued" };
  if (job.status === "RUNNING") return { status: "running" };
  if (job.status === "FAILED" || job.status === "BLOCKED") {
    return {
      status: job.status === "FAILED" ? "failed" : "blocked",
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
    };
  }
  return null;
}

/**
 * Adds a recipe's ingredients to the owner's **current** shopping list: the most recently changed
 * list, created on demand. Merging uses the same dedupe as the website, so re-adding a recipe
 * never doubles its rows on that list.
 */
export async function addRecipeToCurrentShoppingListForBot(
  ownerId: string,
  recipeId: string,
): Promise<BotShoppingListResult | null> {
  if (!(await botUserActive(ownerId))) return null;
  if (!(await recipeExistsForOwner(ownerId, recipeId))) return null;

  let list = await getCurrentShoppingList(ownerId);
  let createdList = false;

  if (!list) {
    const name = he.shoppingList.defaultListName(formatDate(new Date()));
    const id = await createShoppingList(ownerId, name);
    list = { id, name };
    createdList = true;
  }

  const result = await addRecipesToShoppingList(ownerId, list.id, [recipeId]);

  // Do not leave a brand-new empty list behind when the recipe has no ingredients.
  if (createdList && result.added === 0) {
    await deleteShoppingList(ownerId, list.id);
    return { recipeId, list: null, createdList: false, added: 0, skipped: result.skipped };
  }

  if (result.added > 0) {
    if (createdList) {
      await logActivity({
        userId: ownerId,
        action: "SHOPPING_LIST_CREATED",
        targetType: "shoppingList",
        targetId: list.id,
        targetLabel: list.name,
        metadata: { channel: "BOT" },
      });
    }
    await logActivity({
      userId: ownerId,
      action: "SHOPPING_ITEMS_ADDED",
      targetType: "shoppingList",
      targetId: list.id,
      targetLabel: list.name,
      metadata: {
        added: result.added,
        recipes: 1,
        skipped: result.skipped,
        channel: "BOT",
      },
    });
  }

  return {
    recipeId,
    list,
    createdList,
    added: result.added,
    skipped: result.skipped,
  };
}

// ---------------------------------------------------------------------------
// Recipe library (list/search, edit, lifecycle)
// ---------------------------------------------------------------------------

export type BotRecipeListResult = {
  items: BotRecipeSummaryDto[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

/** Owner-scoped library list/search, reusing the website's filters, sorting, and pagination. */
export async function listBotRecipes(
  ownerId: string,
  query: LibraryQuery,
): Promise<BotRecipeListResult> {
  const result = await listRecipesPage(ownerId, query);
  return { ...result, items: result.items.map(toBotRecipeSummary) };
}

/** Current recipe detail → the form values the writer expects, so a patch can be merged safely. */
function recipeDetailToFormValues(recipe: RecipeDetailDto): RecipeFormValues {
  return {
    title: recipe.title,
    description: recipe.description ?? "",
    status: recipe.status,
    language: recipe.language,
    prepTime: recipe.prepTimeMinutes === null ? "" : String(recipe.prepTimeMinutes),
    cookTime: recipe.cookTimeMinutes === null ? "" : String(recipe.cookTimeMinutes),
    totalTime: recipe.totalTimeMinutes === null ? "" : String(recipe.totalTimeMinutes),
    servings: recipe.servingsText ?? recipe.servings ?? "",
    difficulty: recipe.difficulty ?? "",
    notes: recipe.notes ?? "",
    sourceUrl: recipe.sourceUrl ?? "",
    imageData: "",
    removeImage: false,
    categoryId: recipe.category?.id ?? "",
    newCategoryName: "",
    ingredients: recipe.ingredients.map((ingredient) => ({
      name: ingredient.name,
      quantity: ingredient.quantity ?? "",
      unit: ingredient.unit ?? "",
      notes: ingredient.notes ?? "",
      isOptional: ingredient.isOptional,
      confidence: ingredient.confidence,
    })),
    steps: recipe.steps.map((step) => ({
      text: step.text,
      durationMinutes: step.durationMinutes === null ? "" : String(step.durationMinutes),
      temperatureValue: step.temperatureValue ?? "",
      temperatureUnit: step.temperatureUnit ?? "",
      notes: step.notes ?? "",
    })),
  };
}

function applyRecipePatch(target: RecipeFormValues, patch: BotRecipeUpdate): void {
  if (patch.title !== undefined) target.title = patch.title;
  if (patch.description !== undefined) target.description = patch.description;
  if (patch.status !== undefined) target.status = patch.status;
  if (patch.language !== undefined) target.language = patch.language;
  if (patch.prepTimeMinutes !== undefined) target.prepTime = patch.prepTimeMinutes;
  if (patch.cookTimeMinutes !== undefined) target.cookTime = patch.cookTimeMinutes;
  if (patch.totalTimeMinutes !== undefined) target.totalTime = patch.totalTimeMinutes;
  if (patch.servings !== undefined) target.servings = patch.servings;
  if (patch.difficulty !== undefined) target.difficulty = patch.difficulty;
  if (patch.notes !== undefined) target.notes = patch.notes;
  if (patch.sourceUrl !== undefined) target.sourceUrl = patch.sourceUrl;
  if (patch.image !== undefined) {
    target.imageData = patch.image ?? "";
    target.removeImage = patch.image === null || patch.image === "";
  }
  // `folderName` wins over `folderId`, matching the website editor. An absent folder field
  // leaves the current folder untouched.
  if (patch.folderName !== undefined) {
    target.newCategoryName = patch.folderName;
    target.categoryId = "";
  } else if (patch.folderId !== undefined) {
    target.categoryId = patch.folderId ?? "";
    target.newCategoryName = "";
  }
  if (patch.ingredients !== undefined) target.ingredients = patch.ingredients;
  if (patch.steps !== undefined) target.steps = patch.steps;
}

export type BotRecipeUpdateResult =
  | { ok: true; recipe: BotRecipeResponse }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "invalid"; issues: Array<{ path: string; message: string }> };

/**
 * Partial edit: merges the patch with the current recipe, validates the merged record with the
 * same schema the website uses, then calls the domain `updateRecipe`. Only the owner can edit;
 * recipes filed in a folder shared with the caller remain read-only (as on the website).
 */
export async function updateBotRecipe(
  ownerId: string,
  recipeId: string,
  patch: BotRecipeUpdate,
  baseUrl: string,
): Promise<BotRecipeUpdateResult> {
  const existing = await getRecipe(ownerId, recipeId);
  if (!existing || existing.ownerId !== ownerId || existing.deletedAt !== null) {
    return { ok: false, reason: "not_found" };
  }

  const next = recipeDetailToFormValues(existing);
  applyRecipePatch(next, patch);

  const parsed = recipeFormSchema.safeParse(next);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "invalid",
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }

  try {
    await updateRecipe(ownerId, recipeId, parsed.data);
  } catch (error) {
    if (error instanceof RecipeImageError) {
      return {
        ok: false,
        reason: "invalid",
        issues: [
          {
            path: "image",
            message: error.code === "IMAGE_TOO_LARGE" ? he.validation.imageTooLarge : he.validation.imageInvalid,
          },
        ],
      };
    }
    throw error;
  }
  if (patch.favorite !== undefined) {
    await setRecipeFavorite(ownerId, recipeId, patch.favorite);
  }

  await logActivity({
    userId: ownerId,
    action: "RECIPE_UPDATED",
    targetType: "recipe",
    targetId: recipeId,
    targetLabel: parsed.data.title,
    metadata: { channel: "BOT", status: parsed.data.status },
  });

  const recipe = await getBotRecipe(recipeId, baseUrl, ownerId);
  if (!recipe) return { ok: false, reason: "not_found" };
  return { ok: true, recipe };
}

export type BotRecipeActionResult = { ok: true } | { ok: false; reason: "not_found" };

/** Moves an owned recipe to the trash. Idempotent when it is already trashed. */
export async function trashBotRecipe(
  ownerId: string,
  recipeId: string,
): Promise<BotRecipeActionResult> {
  const existing = await getRecipe(ownerId, recipeId);
  if (!existing || existing.ownerId !== ownerId) return { ok: false, reason: "not_found" };

  if (existing.deletedAt === null) {
    const trashed = await trashRecipe(ownerId, recipeId);
    if (!trashed) return { ok: false, reason: "not_found" };
    await logActivity({
      userId: ownerId,
      action: "RECIPE_TRASHED",
      targetType: "recipe",
      targetId: recipeId,
      targetLabel: existing.title,
      metadata: { channel: "BOT" },
    });
  }

  return { ok: true };
}

/** Restores an owned recipe from the trash. Idempotent when it is already live. */
export async function restoreBotRecipe(
  ownerId: string,
  recipeId: string,
): Promise<BotRecipeActionResult> {
  const existing = await getRecipe(ownerId, recipeId);
  if (!existing || existing.ownerId !== ownerId) return { ok: false, reason: "not_found" };

  if (existing.deletedAt !== null) {
    const restored = await restoreRecipe(ownerId, recipeId);
    if (!restored) return { ok: false, reason: "not_found" };
    await logActivity({
      userId: ownerId,
      action: "RECIPE_RESTORED",
      targetType: "recipe",
      targetId: recipeId,
      targetLabel: existing.title,
      metadata: { channel: "BOT" },
    });
  }

  return { ok: true };
}

/** Confirms a draft/needs-review recipe as ready. Idempotent when it is already ready. */
export async function approveBotRecipe(
  ownerId: string,
  recipeId: string,
): Promise<BotRecipeActionResult> {
  const existing = await getRecipe(ownerId, recipeId);
  if (!existing || existing.ownerId !== ownerId || existing.deletedAt !== null) {
    return { ok: false, reason: "not_found" };
  }

  const approved = await approveRecipe(ownerId, recipeId);
  if (approved) {
    await logActivity({
      userId: ownerId,
      action: "RECIPE_APPROVED",
      targetType: "recipe",
      targetId: recipeId,
      targetLabel: existing.title,
      metadata: { channel: "BOT" },
    });
  }

  return { ok: true };
}

export type BotCookRecipeResult =
  | { ok: true; cookedAt: string; outcome: CookingAttemptFormValues["outcome"]; rating: number | null }
  | { ok: false; reason: "not_found" };

/** Records a cooking attempt ("done") for an owned, live recipe. */
export async function cookBotRecipe(
  ownerId: string,
  recipeId: string,
  values: CookingAttemptFormValues,
  cookedAt: Date,
): Promise<BotCookRecipeResult> {
  const existing = await getRecipe(ownerId, recipeId);
  if (!existing || existing.ownerId !== ownerId || existing.deletedAt !== null) {
    return { ok: false, reason: "not_found" };
  }

  try {
    await addCookingAttempt(ownerId, recipeId, values, cookedAt);
  } catch (error) {
    if (error instanceof Error && error.message === "RECIPE_NOT_FOUND") {
      return { ok: false, reason: "not_found" };
    }
    throw error;
  }

  const rating = values.rating === "" ? null : Number(values.rating);
  await logActivity({
    userId: ownerId,
    action: "RECIPE_COOKED",
    targetType: "recipe",
    targetId: recipeId,
    targetLabel: existing.title,
    metadata: { channel: "BOT", outcome: values.outcome, rating },
  });

  return { ok: true, cookedAt: cookedAt.toISOString(), outcome: values.outcome, rating };
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

export type BotFolderDto = {
  id: string;
  name: string;
  parentId: string | null;
  recipeCount: number;
  subtreeRecipeCount: number;
  subfolderCount: number;
  isShared: boolean;
  sharedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Own folders plus folders shared with the owner, optionally filtered by name. */
export async function listBotFolders(
  ownerId: string,
  search = "",
): Promise<BotFolderDto[]> {
  const [own, shared] = await Promise.all([
    listCategories(ownerId),
    listSharedCategories(ownerId),
  ]);

  const folders: BotFolderDto[] = [
    ...own.map<BotFolderDto>((folder) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      recipeCount: folder.recipeCount,
      subtreeRecipeCount: folder.subtreeRecipeCount,
      subfolderCount: folder.subfolderCount,
      isShared: false,
      sharedBy: null,
      createdAt: folder.createdAt,
      updatedAt: folder.updatedAt,
    })),
    ...shared.map<BotFolderDto>((folder) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      recipeCount: folder.recipeCount,
      subtreeRecipeCount: folder.subtreeRecipeCount,
      subfolderCount: folder.subfolderCount,
      isShared: true,
      sharedBy: folder.owner.displayName,
      createdAt: folder.createdAt,
      updatedAt: folder.updatedAt,
    })),
  ];

  const needle = search.trim().toLowerCase();
  return folders
    .filter((folder) => needle === "" || folder.name.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
}

export type BotFolderCreateResult =
  | { ok: true; folder: CategoryOptionDto }
  | { ok: false; reason: "name_taken" | "parent_not_found" };

/** Creates an owned folder (optionally nested under `parentId`). */
export async function createBotFolder(
  ownerId: string,
  name: string,
  parentId: string | null,
): Promise<BotFolderCreateResult> {
  try {
    const folder = await createCategory(ownerId, name, parentId);
    await logActivity({
      userId: ownerId,
      action: "CATEGORY_CREATED",
      targetType: "folder",
      targetId: folder.id,
      targetLabel: folder.name,
      metadata: { channel: "BOT", parentId: folder.parentId },
    });
    return { ok: true, folder };
  } catch (error) {
    if (error instanceof Error && error.message === "CATEGORY_NAME_TAKEN") {
      return { ok: false, reason: "name_taken" };
    }
    if (error instanceof Error && error.message === "CATEGORY_NOT_FOUND") {
      return { ok: false, reason: "parent_not_found" };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Named shopping lists
// ---------------------------------------------------------------------------

export async function listBotShoppingLists(
  ownerId: string,
): Promise<ShoppingListSummaryDto[]> {
  return listShoppingLists(ownerId);
}

export async function getBotShoppingList(
  ownerId: string,
  listId: string,
): Promise<ShoppingListDto | null> {
  return getShoppingList(ownerId, listId);
}

export type BotNamedShoppingListResult =
  | { ok: true; list: ShoppingListDto }
  | { ok: false; reason: "not_found" };

export async function createBotShoppingList(
  ownerId: string,
  name: string,
): Promise<BotNamedShoppingListResult> {
  const id = await createShoppingList(ownerId, name);
  await logActivity({
    userId: ownerId,
    action: "SHOPPING_LIST_CREATED",
    targetType: "shoppingList",
    targetId: id,
    targetLabel: name,
    metadata: { channel: "BOT" },
  });

  const list = await getShoppingList(ownerId, id);
  if (!list) return { ok: false, reason: "not_found" };
  return { ok: true, list };
}

export async function renameBotShoppingList(
  ownerId: string,
  listId: string,
  name: string,
): Promise<BotNamedShoppingListResult> {
  const renamed = await renameShoppingList(ownerId, listId, name);
  if (!renamed) return { ok: false, reason: "not_found" };

  const list = await getShoppingList(ownerId, listId);
  if (!list) return { ok: false, reason: "not_found" };

  await logActivity({
    userId: ownerId,
    action: "SHOPPING_LIST_RENAMED",
    targetType: "shoppingList",
    targetId: listId,
    targetLabel: name,
    metadata: { channel: "BOT" },
  });
  return { ok: true, list };
}

export async function deleteBotShoppingList(
  ownerId: string,
  listId: string,
): Promise<boolean> {
  const existing = await getShoppingList(ownerId, listId);
  if (!existing) return false;

  const deleted = await deleteShoppingList(ownerId, listId);
  if (deleted) {
    await logActivity({
      userId: ownerId,
      action: "SHOPPING_LIST_DELETED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: existing.name,
      metadata: { channel: "BOT" },
    });
  }
  return deleted;
}

export type BotAddRecipeToShoppingListResult =
  | {
      ok: true;
      recipeId: string;
      list: { id: string; name: string };
      added: number;
      skipped: number;
    }
  | { ok: false; reason: "list_not_found" | "recipe_not_found" };

/** Adds one owned live recipe's ingredients to a specific named list. */
export async function addBotRecipeToShoppingList(
  ownerId: string,
  listId: string,
  recipeId: string,
): Promise<BotAddRecipeToShoppingListResult> {
  const list = await getShoppingList(ownerId, listId);
  if (!list) return { ok: false, reason: "list_not_found" };
  if (!(await recipeExistsForOwner(ownerId, recipeId))) {
    return { ok: false, reason: "recipe_not_found" };
  }

  const result = await addRecipesToShoppingList(ownerId, listId, [recipeId]);
  if (result.added > 0) {
    await logActivity({
      userId: ownerId,
      action: "SHOPPING_ITEMS_ADDED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list.name,
      metadata: {
        added: result.added,
        recipes: result.recipes,
        skipped: result.skipped,
        channel: "BOT",
      },
    });
  }

  return {
    ok: true,
    recipeId,
    list: { id: list.id, name: list.name },
    added: result.added,
    skipped: result.skipped,
  };
}

export type BotAddShoppingListItemResult =
  | { ok: true; itemId: string }
  | { ok: false; reason: "list_not_found" | "recipe_not_found" };

/** Adds a manual item (optionally attributed to one of the owner's recipes) to a named list. */
export async function addBotShoppingListItem(
  ownerId: string,
  listId: string,
  values: ShoppingListItemFormValues,
): Promise<BotAddShoppingListItemResult> {
  const list = await getShoppingList(ownerId, listId);
  if (!list) return { ok: false, reason: "list_not_found" };

  try {
    const itemId = await addManualShoppingListItem(ownerId, listId, values);
    await logActivity({
      userId: ownerId,
      action: "SHOPPING_ITEM_ADDED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list.name,
      metadata: { channel: "BOT", item: values.name },
    });
    return { ok: true, itemId };
  } catch (error) {
    if (error instanceof Error && error.message === "RECIPE_NOT_FOUND") {
      return { ok: false, reason: "recipe_not_found" };
    }
    if (error instanceof Error && error.message === "SHOPPING_LIST_NOT_FOUND") {
      return { ok: false, reason: "list_not_found" };
    }
    throw error;
  }
}

/** Marks one item bought/not bought, scoped to both the owner and the list in the URL. */
export async function setBotShoppingListItemChecked(
  ownerId: string,
  listId: string,
  itemId: string,
  isChecked: boolean,
): Promise<boolean> {
  const item = await prisma.shoppingListItem.findFirst({
    where: { id: itemId, ownerId, listId },
    select: { id: true, name: true },
  });
  if (!item) return false;

  const changed = await setShoppingListItemChecked(ownerId, itemId, isChecked);
  if (changed) {
    await logActivity({
      userId: ownerId,
      action: isChecked ? "SHOPPING_ITEM_CHECKED" : "SHOPPING_ITEM_UNCHECKED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: item.name,
      metadata: { channel: "BOT" },
    });
  }
  return changed;
}

export async function removeBotShoppingListItem(
  ownerId: string,
  listId: string,
  itemId: string,
): Promise<boolean> {
  const item = await prisma.shoppingListItem.findFirst({
    where: { id: itemId, ownerId, listId },
    select: { id: true, name: true },
  });
  if (!item) return false;

  const removed = await removeShoppingListItem(ownerId, itemId);
  if (removed) {
    await logActivity({
      userId: ownerId,
      action: "SHOPPING_ITEM_REMOVED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: item.name,
      metadata: { channel: "BOT" },
    });
  }
  return removed;
}

/** Empties a list (or only its checked items). Returns the number removed, or null if not owned. */
export async function clearBotShoppingList(
  ownerId: string,
  listId: string,
  checkedOnly: boolean,
): Promise<number | null> {
  const list = await getShoppingList(ownerId, listId);
  if (!list) return null;

  const cleared = checkedOnly
    ? await clearCheckedShoppingListItems(ownerId, listId)
    : await clearShoppingList(ownerId, listId);

  if (cleared > 0) {
    await logActivity({
      userId: ownerId,
      action: checkedOnly ? "SHOPPING_CHECKED_CLEARED" : "SHOPPING_LIST_CLEARED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list.name,
      metadata: { channel: "BOT", cleared },
    });
  }
  return cleared;
}
