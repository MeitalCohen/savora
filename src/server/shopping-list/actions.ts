"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import { requireUser } from "@/server/auth/current-user";

import {
  parseOptionalListName,
  parseSelectedRecipeIds,
  parseShoppingListItemFormData,
  parseShoppingListNameFormData,
  parseShoppingListTarget,
  shoppingListNameSchema,
  type ShoppingListValidationIssue,
} from "./schema";
import {
  addIngredientToShoppingList,
  addManualShoppingListItem,
  addRecipesToShoppingList,
  clearCheckedShoppingListItems,
  clearShoppingList,
  createShoppingList,
  deleteShoppingList,
  getCurrentShoppingList,
  getShoppingList,
  removeShoppingListItem,
  renameShoppingList,
  setShoppingListItemChecked,
  type AddRecipeIngredientsResult,
} from "./service";

/**
 * Server Actions for shopping lists.
 *
 * Authorization is re-checked in every action (`requireUser`), and the service scopes each read and
 * write by `ownerId`, because Server Actions are reachable by direct POST.
 */

export type ShoppingListFormState = {
  message: string;
  issues: ShoppingListValidationIssue[];
} | null;

/**
 * Result of the per-ingredient "add to shopping list" button on a recipe page.
 *
 * `needs-list-name` tells the client to open the "create a list" popup; the client then submits
 * again with `listName`. `added`/`skipped` close the popup and show the outcome next to the list.
 */
export type AddIngredientToShoppingListFormState = {
  status: "added" | "skipped" | "needs-list-name" | "error";
  ingredientId: string;
  message: string;
  listId: string | null;
  listName: string | null;
} | null;

/**
 * The library selection form: copies the ingredients of the chosen recipes into a **new** list or
 * merges them into an **existing** one, then opens that list with a summary of what was added and
 * what was already there.
 */
export async function addSelectedRecipesToShoppingListAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeIds = parseSelectedRecipeIds(formData);
  const targetListId = parseShoppingListTarget(formData);

  let listId = targetListId;
  let createdList = false;
  let createdListName: string | null = null;

  if (listId === null) {
    if (recipeIds.length === 0) redirect("/");

    const name =
      parseOptionalListName(formData) || he.shoppingList.defaultListName(formatDate(new Date()));
    listId = await createShoppingList(user.id, name);
    createdList = true;
    createdListName = name;
  }

  let result: AddRecipeIngredientsResult;
  try {
    result = await addRecipesToShoppingList(user.id, listId, recipeIds);
  } catch (error) {
    if (error instanceof Error && error.message === "SHOPPING_LIST_NOT_FOUND") {
      redirect("/shopping-list?error=missing");
    }
    throw error;
  }

  // Do not leave an empty list behind when the chosen recipes had no ingredients to copy.
  if (createdList && result.added === 0) {
    await deleteShoppingList(user.id, listId);
    revalidatePath("/shopping-list");
    redirect("/shopping-list?empty=1");
  }

  const list = await getShoppingList(user.id, listId);
  if (createdList) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_LIST_CREATED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: createdListName,
      metadata: { channel: "WEBSITE" },
    });
  }
  if (result.added > 0) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_ITEMS_ADDED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list?.name ?? createdListName,
      metadata: {
        added: result.added,
        recipes: result.recipes,
        skipped: result.skipped,
        channel: "WEBSITE",
      },
    });
  }

  revalidatePath("/");
  revalidatePath("/shopping-list");
  revalidatePath(listPath(listId));

  const params = new URLSearchParams({
    added: String(result.added),
    skipped: String(result.skipped),
    recipes: String(result.recipes),
  });

  redirect(`${listPath(listId)}?${params.toString()}`);
}

/**
 * Adds one ingredient of a recipe to the owner's current shopping list.
 *
 * "Current" is the most recently changed list, matching the bot command. When the owner has no
 * list yet the action answers `needs-list-name`; the popup resubmits with the name the user
 * typed, the list is created, and the ingredient goes into it in the same round trip.
 *
 * The recipe/ingredient ownership and the snapshot/dedupe rules live in the service.
 */
export async function addRecipeIngredientToShoppingListAction(
  _previousState: AddIngredientToShoppingListFormState,
  formData: FormData,
): Promise<AddIngredientToShoppingListFormState> {
  const user = await requireUser();
  const recipeId = readFormField(formData, "recipeId");
  const ingredientId = readFormField(formData, "ingredientId");

  if (recipeId === "" || ingredientId === "") {
    return {
      status: "error",
      ingredientId,
      message: he.shoppingList.ingredientAddFailed,
      listId: null,
      listName: null,
    };
  }

  let list = await getCurrentShoppingList(user.id);
  let createdList = false;

  if (!list) {
    const listName = readFormField(formData, "listName");
    if (listName === "") {
      return {
        status: "needs-list-name",
        ingredientId,
        message: he.shoppingList.createListPromptBody,
        listId: null,
        listName: null,
      };
    }

    const parsedName = shoppingListNameSchema.safeParse(listName);
    if (!parsedName.success) {
      return {
        status: "needs-list-name",
        ingredientId,
        message: parsedName.error.issues[0]?.message ?? he.shoppingList.listNameRequired,
        listId: null,
        listName: null,
      };
    }

    const id = await createShoppingList(user.id, parsedName.data);
    list = { id, name: parsedName.data };
    createdList = true;
  }

  let result: Awaited<ReturnType<typeof addIngredientToShoppingList>>;
  try {
    result = await addIngredientToShoppingList(user.id, list.id, recipeId, ingredientId);
  } catch (error) {
    if (createdList) await deleteShoppingList(user.id, list.id);
    if (error instanceof Error && error.message === "SHOPPING_LIST_NOT_FOUND") {
      return {
        status: "error",
        ingredientId,
        message: he.shoppingList.listNotFound,
        listId: null,
        listName: null,
      };
    }
    throw error;
  }

  if (!result) {
    // Do not leave an empty list behind when the ingredient could not be copied.
    if (createdList) await deleteShoppingList(user.id, list.id);
    return {
      status: "error",
      ingredientId,
      message: he.shoppingList.ingredientNotFound,
      listId: null,
      listName: null,
    };
  }

  if (createdList) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_LIST_CREATED",
      targetType: "shoppingList",
      targetId: list.id,
      targetLabel: list.name,
      metadata: { channel: "WEBSITE" },
    });
  }

  if (result.added) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_ITEM_ADDED",
      targetType: "shoppingList",
      targetId: list.id,
      targetLabel: result.ingredientName,
      metadata: {
        recipeId,
        recipeTitle: result.recipeTitle,
        channel: "WEBSITE",
      },
    });
  }

  revalidatePath("/");
  revalidatePath("/shopping-list");
  revalidatePath(listPath(list.id));
  revalidatePath(`/recipes/${recipeId}`);

  return {
    status: result.added ? "added" : "skipped",
    ingredientId,
    message: result.added
      ? he.shoppingList.ingredientAdded(result.ingredientName, list.name)
      : he.shoppingList.ingredientAlreadyThere(result.ingredientName, list.name),
    listId: list.id,
    listName: list.name,
  };
}

export async function createShoppingListAction(
  _previousState: ShoppingListFormState,
  formData: FormData,
): Promise<ShoppingListFormState> {
  const user = await requireUser();
  const parsed = parseShoppingListNameFormData(formData);

  if (!parsed.ok) return { message: parsed.message, issues: parsed.issues };

  const listId = await createShoppingList(user.id, parsed.data.name);

  await logActivity({
    userId: user.id,
    action: "SHOPPING_LIST_CREATED",
    targetType: "shoppingList",
    targetId: listId,
    targetLabel: parsed.data.name,
    metadata: { channel: "WEBSITE" },
  });

  revalidatePath("/shopping-list");
  redirect(listPath(listId));
}

export async function renameShoppingListAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const listId = formData.get("listId");
  if (typeof listId !== "string" || listId === "") redirect("/shopping-list");

  const parsed = parseShoppingListNameFormData(formData);
  if (!parsed.ok) redirect(`${listPath(listId)}?rename=invalid`);

  const renamed = await renameShoppingList(user.id, listId, parsed.data.name);
  if (!renamed) redirect("/shopping-list");

  await logActivity({
    userId: user.id,
    action: "SHOPPING_LIST_RENAMED",
    targetType: "shoppingList",
    targetId: listId,
    targetLabel: parsed.data.name,
  });

  revalidatePath("/shopping-list");
  revalidatePath(listPath(listId));
  redirect(`${listPath(listId)}?rename=ok`);
}

/** Deletes a list and its items. The recipes it referenced are untouched. */
export async function deleteShoppingListAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const listId = formData.get("id");
  if (typeof listId !== "string" || listId === "") return;

  const list = await getShoppingList(user.id, listId);
  const deleted = await deleteShoppingList(user.id, listId);
  if (deleted) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_LIST_DELETED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list?.name ?? null,
    });
  }

  revalidatePath("/");
  revalidatePath("/shopping-list");
  redirect("/shopping-list");
}

export async function addShoppingListItemAction(
  _previousState: ShoppingListFormState,
  formData: FormData,
): Promise<ShoppingListFormState> {
  const user = await requireUser();
  const listId = formData.get("listId");
  if (typeof listId !== "string" || listId === "") {
    return { message: he.shoppingList.listNotFound, issues: [] };
  }

  const parsed = parseShoppingListItemFormData(formData);
  if (!parsed.ok) return { message: parsed.message, issues: parsed.issues };

  try {
    await addManualShoppingListItem(user.id, listId, parsed.data);
  } catch (error) {
    if (error instanceof Error && error.message === "RECIPE_NOT_FOUND") {
      return { message: he.shoppingList.recipeNotFound, issues: [] };
    }
    if (error instanceof Error && error.message === "SHOPPING_LIST_NOT_FOUND") {
      return { message: he.shoppingList.listNotFound, issues: [] };
    }
    throw error;
  }

  await logActivity({
    userId: user.id,
    action: "SHOPPING_ITEM_ADDED",
    targetType: "shoppingList",
    targetId: listId,
    targetLabel: parsed.data.name,
  });

  revalidatePath("/");
  revalidatePath("/shopping-list");
  revalidatePath(listPath(listId));

  return { message: he.shoppingList.itemAdded, issues: [] };
}

/** Bought / not bought. */
export async function toggleShoppingListItemAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = formData.get("id");
  const next = formData.get("next");
  const listId = formData.get("listId");

  if (typeof id !== "string" || id === "" || (next !== "0" && next !== "1")) return;

  const listIdValue = typeof listId === "string" && listId !== "" ? listId : null;
  const itemName = await findItemName(user.id, listIdValue, id);

  const updated = await setShoppingListItemChecked(user.id, id, next === "1");
  if (!updated) return;

  await logActivity({
    userId: user.id,
    action: next === "1" ? "SHOPPING_ITEM_CHECKED" : "SHOPPING_ITEM_UNCHECKED",
    targetType: "shoppingList",
    targetId: listIdValue,
    targetLabel: itemName,
  });

  revalidateAfterItemChange(listIdValue);
}

export async function removeShoppingListItemAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = formData.get("id");
  const listId = formData.get("listId");
  if (typeof id !== "string" || id === "") return;

  const listIdValue = typeof listId === "string" && listId !== "" ? listId : null;
  const itemName = await findItemName(user.id, listIdValue, id);

  const removed = await removeShoppingListItem(user.id, id);
  if (removed) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_ITEM_REMOVED",
      targetType: "shoppingList",
      targetId: listIdValue,
      targetLabel: itemName,
    });
  }

  revalidateAfterItemChange(listIdValue);
}

export async function clearCheckedShoppingListItemsAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const listId = formData.get("listId");
  if (typeof listId !== "string" || listId === "") return;

  const list = await getShoppingList(user.id, listId);
  const removed = await clearCheckedShoppingListItems(user.id, listId);
  if (removed > 0) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_CHECKED_CLEARED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list?.name ?? null,
      metadata: { removed },
    });
  }

  revalidateAfterItemChange(listId);
}

/** Empties the items of one list. The UI puts a confirmation dialog in front of this. */
export async function clearShoppingListAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const listId = formData.get("listId");
  if (typeof listId !== "string" || listId === "") return;

  const list = await getShoppingList(user.id, listId);
  const removed = await clearShoppingList(user.id, listId);
  if (removed > 0) {
    await logActivity({
      userId: user.id,
      action: "SHOPPING_LIST_CLEARED",
      targetType: "shoppingList",
      targetId: listId,
      targetLabel: list?.name ?? null,
      metadata: { removed },
    });
  }

  revalidateAfterItemChange(listId);
}

function listPath(listId: string): string {
  return `/shopping-list/${listId}`;
}

/** Reads one trimmed text field; ids are capped defensively like the other form parsers. */
function readFormField(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, 200) : "";
}

/** Best-effort lookup of an item's name for the activity feed (only when the list id is known). */
async function findItemName(
  ownerId: string,
  listId: string | null,
  itemId: string,
): Promise<string | null> {
  if (!listId) return null;
  const list = await getShoppingList(ownerId, listId);
  if (!list) return null;

  for (const group of list.groups) {
    const item = group.items.find((candidate) => candidate.id === itemId);
    if (item) return item.name;
  }
  return null;
}

function revalidateAfterItemChange(listId: string | null): void {
  revalidatePath("/");
  revalidatePath("/shopping-list");
  if (listId) revalidatePath(listPath(listId));
}
