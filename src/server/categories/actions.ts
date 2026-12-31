"use server";

import { revalidatePath } from "next/cache";

import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import { requireUser } from "@/server/auth/current-user";

import {
  parseCategoryNameFormData,
  parseCategoryParentId,
  parseDeleteCategoryFormData,
  parseMoveCategoryFormData,
  parseMoveRecipesFormData,
  parseShareCategoryFormData,
} from "./schema";
import {
  assignRecipesToCategory,
  createCategory,
  deleteCategory,
  deleteCategoryWithOptions,
  findOrCreateCategoryId,
  getCategory,
  moveCategory,
  removeCategoryShare,
  renameCategory,
  shareCategoryByEmails,
} from "./service";

/**
 * Server Actions for recipe categories ("folders").
 *
 * Authorization is re-checked in every action (`requireUser`), and the service scopes each read
 * and write by `ownerId`, because Server Actions are reachable by direct POST.
 */

export type CategoryFormState = {
  status: "created" | "updated" | "error";
  message: string;
} | null;

function errorState(message: string): CategoryFormState {
  return { status: "error", message };
}

function revalidateCategories(): void {
  revalidatePath("/");
  revalidatePath("/folders");
  revalidatePath("/recipes/new");
  revalidatePath("/trash");
  // Renaming/deleting a folder changes the chip on every recipe page it is shown on.
  revalidatePath("/recipes/[id]", "page");
}

export async function createCategoryAction(
  _previousState: CategoryFormState,
  formData: FormData,
): Promise<CategoryFormState> {
  const user = await requireUser();
  const parsed = parseCategoryNameFormData(formData);
  if (!parsed.ok) return errorState(parsed.message);
  const parentId = parseCategoryParentId(formData);

  let category: { id: string; name: string; parentId: string | null };
  try {
    category = await createCategory(user.id, parsed.data.name, parentId);
  } catch (error) {
    if (error instanceof Error && error.message === "CATEGORY_NOT_FOUND") {
      return errorState(he.categories.notFound);
    }
    if (error instanceof Error && error.message === "CATEGORY_NAME_TAKEN") {
      return errorState(he.categories.nameTaken);
    }
    throw error;
  }

  await logActivity({
    userId: user.id,
    action: "CATEGORY_CREATED",
    targetType: "category",
    targetId: category.id,
    targetLabel: category.name,
    metadata: { channel: "WEBSITE", parentId: category.parentId },
  });

  revalidateCategories();
  return { status: "created", message: he.categories.created };
}

export async function renameCategoryAction(
  _previousState: CategoryFormState,
  formData: FormData,
): Promise<CategoryFormState> {
  const user = await requireUser();
  const categoryId = formData.get("id");
  if (typeof categoryId !== "string" || categoryId === "") {
    return errorState(he.categories.notFound);
  }

  const parsed = parseCategoryNameFormData(formData);
  if (!parsed.ok) return errorState(parsed.message);

  let category: { id: string; name: string };
  try {
    category = await renameCategory(user.id, categoryId, parsed.data.name);
  } catch (error) {
    if (error instanceof Error && error.message === "CATEGORY_NOT_FOUND") {
      return errorState(he.categories.notFound);
    }
    if (error instanceof Error && error.message === "CATEGORY_NAME_TAKEN") {
      return errorState(he.categories.nameTaken);
    }
    throw error;
  }

  await logActivity({
    userId: user.id,
    action: "CATEGORY_RENAMED",
    targetType: "category",
    targetId: category.id,
    targetLabel: category.name,
    metadata: { channel: "WEBSITE" },
  });

  revalidateCategories();
  return { status: "updated", message: he.categories.renamed };
}

export type MoveCategoryFormState = {
  status: "moved" | "error";
  message: string;
} | null;

/** Moves an owned folder (with its subtree) to another parent or to the top level. */
export async function moveCategoryAction(
  _previousState: MoveCategoryFormState,
  formData: FormData,
): Promise<MoveCategoryFormState> {
  const user = await requireUser();
  const parsed = parseMoveCategoryFormData(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };

  let category: { id: string; name: string; parentId: string | null };
  try {
    category = await moveCategory(user.id, parsed.data.id, parsed.data.parentId);
  } catch (error) {
    if (error instanceof Error && error.message === "CATEGORY_MOVE_INVALID") {
      return { status: "error", message: he.categories.moveFolderInvalid };
    }
    if (error instanceof Error && error.message === "CATEGORY_NOT_FOUND") {
      return { status: "error", message: he.categories.notFound };
    }
    throw error;
  }

  await logActivity({
    userId: user.id,
    action: "CATEGORY_MOVED",
    targetType: "category",
    targetId: category.id,
    targetLabel: category.name,
    metadata: { channel: "WEBSITE", parentId: category.parentId },
  });

  revalidateCategories();
  return { status: "moved", message: he.categories.movedFolder };
}

/** Deleting a folder only unfiles its recipes; they stay in the library. */
export async function deleteCategoryAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const categoryId = formData.get("id");
  if (typeof categoryId !== "string" || categoryId === "") return;

  const deletedName = await deleteCategory(user.id, categoryId);
  if (deletedName === null) return;

  await logActivity({
    userId: user.id,
    action: "CATEGORY_DELETED",
    targetType: "category",
    targetId: categoryId,
    targetLabel: deletedName,
    metadata: { channel: "WEBSITE" },
  });

  revalidateCategories();
}

export type DeleteCategoryFormState = {
  status: "deleted" | "error";
  message: string;
} | null;

function revalidateAfterCategoryDelete(): void {
  revalidateCategories();
}

/**
 * Deletes a folder (and its subfolders). The popup sends where the recipes in the whole subtree
 * should go: `mode=move` + `targetCategoryId` files them into another folder, otherwise they
 * are kept without a folder. Recipes are never deleted.
 */
export async function deleteCategoryWithOptionsAction(
  _previousState: DeleteCategoryFormState,
  formData: FormData,
): Promise<DeleteCategoryFormState> {
  const user = await requireUser();
  const parsed = parseDeleteCategoryFormData(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };

  let result: Awaited<ReturnType<typeof deleteCategoryWithOptions>>;
  try {
    result = await deleteCategoryWithOptions(user.id, parsed.data.id, {
      mode: parsed.data.mode,
      targetCategoryId: parsed.data.targetCategoryId,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CATEGORY_TARGET_REQUIRED") {
      return { status: "error", message: he.categories.deleteTargetRequired };
    }
    if (error instanceof Error && error.message === "CATEGORY_TARGET_INVALID") {
      return { status: "error", message: he.categories.deleteTargetInvalid };
    }
    throw error;
  }

  if (result === null) return { status: "error", message: he.categories.notFound };

  await logActivity({
    userId: user.id,
    action: "CATEGORY_DELETED",
    targetType: "category",
    targetId: parsed.data.id,
    targetLabel: result.name,
    metadata: {
      channel: "WEBSITE",
      mode: parsed.data.mode,
      moved: result.movedRecipes,
      movedTo: result.movedTo?.name ?? null,
      deletedFolders: result.deletedFolderCount,
    },
  });

  revalidateAfterCategoryDelete();
  return { status: "deleted", message: he.categories.deleted };
}

export type ShareCategoryFormState = {
  status: "shared" | "error";
  message: string;
  okAt?: number;
} | null;

function shareError(message: string): ShareCategoryFormState {
  return { status: "error", message };
}

/** Shares an owned folder with existing users by email (optionally including its subfolders). */
export async function shareCategoryAction(
  _previousState: ShareCategoryFormState,
  formData: FormData,
): Promise<ShareCategoryFormState> {
  const user = await requireUser();
  const parsed = parseShareCategoryFormData(formData);
  if (!parsed.ok) return shareError(parsed.message);

  const category = await getCategory(user.id, parsed.data.categoryId);
  if (!category) return shareError(he.categories.notFound);

  const result = await shareCategoryByEmails(
    user.id,
    parsed.data.categoryId,
    parsed.data.emails,
    parsed.data.includeSubfolders,
  );
  if (!result.ok) {
    switch (result.reason) {
      case "notFound":
        return shareError(he.categories.notFound);
      case "noEmails":
        return shareError(he.categories.shareNoEmails);
      case "unknownEmails":
        return shareError(
          he.categories.shareUnknownEmails((result.unknownEmails ?? []).join(", ")),
        );
      case "onlySelf":
      default:
        return shareError(he.categories.shareOnlySelf);
    }
  }

  await logActivity({
    userId: user.id,
    action: "CATEGORY_SHARED",
    targetType: "category",
    targetId: parsed.data.categoryId,
    targetLabel: category.name,
    metadata: {
      channel: "WEBSITE",
      recipients: parsed.data.emails.join(","),
      includeSubfolders: parsed.data.includeSubfolders,
      added: result.shared,
      updated: result.updated,
    },
  });

  revalidateCategories();
  return {
    status: "shared",
    message: he.categories.sharedDone(result.shared + result.updated),
    okAt: Date.now(),
  };
}

/** Removes one share from a folder owned by the signed-in user. */
export async function removeCategoryShareAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const rawShareId = formData.get("shareId");
  const shareId = typeof rawShareId === "string" ? rawShareId.trim() : "";
  if (shareId === "") return;

  const removed = await removeCategoryShare(user.id, shareId);
  if (removed === null) return;

  await logActivity({
    userId: user.id,
    action: "CATEGORY_UNSHARED",
    targetType: "category",
    targetId: removed.categoryId,
    targetLabel: removed.categoryName,
    metadata: { channel: "WEBSITE", email: removed.userEmail },
  });

  revalidateCategories();
}

export type MoveRecipesFormState = {
  status: "moved" | "error";
  message: string;
} | null;

/**
 * Bulk-files the recipes selected in the library into an existing folder, a brand-new folder, or
 * out of every folder ("ללא תיקייה"). Every recipe and the target folder are scoped to the owner;
 * foreign recipe ids are ignored by the update, and a foreign folder id is refused.
 */
export async function moveSelectedRecipesToCategoryAction(
  _previousState: MoveRecipesFormState,
  formData: FormData,
): Promise<MoveRecipesFormState> {
  const user = await requireUser();
  const parsed = parseMoveRecipesFormData(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message };

  let categoryId: string | null = null;
  let categoryLabel: string | null = he.fields.noCategory;

  try {
    if (parsed.data.newCategoryName !== "") {
      categoryId = await findOrCreateCategoryId(user.id, parsed.data.newCategoryName);
      categoryLabel = parsed.data.newCategoryName;
    } else if (parsed.data.categoryId !== "") {
      const category = await getCategory(user.id, parsed.data.categoryId);
      if (!category) return { status: "error", message: he.categories.notFound };
      categoryId = category.id;
      categoryLabel = category.name;
    }

    const moved = await assignRecipesToCategory(user.id, parsed.data.recipeIds, categoryId);
    if (moved === 0) return { status: "error", message: he.categories.moveFailed };

    await logActivity({
      userId: user.id,
      action: "RECIPE_UPDATED",
      targetType: "category",
      targetId: categoryId,
      targetLabel: categoryLabel,
      metadata: { channel: "WEBSITE", moved, bulk: true },
    });

    revalidateCategories();
    return { status: "moved", message: he.categories.moved(moved) };
  } catch (error) {
    if (error instanceof Error && error.message === "CATEGORY_NOT_FOUND") {
      return { status: "error", message: he.categories.notFound };
    }
    throw error;
  }
}
