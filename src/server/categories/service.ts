import { cache } from "react";

import {
  categorySelectLabel,
  descendantCategoryIds,
  flattenCategoryTree,
} from "@/lib/categories";
import { prisma } from "@/server/db";

/**
 * Recipe category ("folder") domain service.
 *
 * Rules encoded here:
 * - every read and write is scoped by `ownerId` — folders are as private as the recipes inside;
 * - folders form a tree (`parentId`): names are unique per owner across all folders (top-level
 *   and subfolders alike), compared case-insensitively after whitespace normalization;
 * - deleting a folder deletes its subfolders too, but never deletes recipes: every recipe in
 *   the whole subtree is either moved to a chosen folder or unfiled (categoryId -> null), in
 *   one transaction, so a deleted folder cannot leave dangling references behind.
 */

export type CategoryDto = {
  id: string;
  name: string;
  parentId: string | null;
  /** Live library recipes filed directly in this folder. */
  recipeCount: number;
  /** Live library recipes in this folder and all of its subfolders. */
  subtreeRecipeCount: number;
  /** Number of nested subfolders (all levels below this folder). */
  subfolderCount: number;
  createdAt: string;
  updatedAt: string;
};

export type CategoryOptionDto = { id: string; name: string; parentId: string | null };

/** Display form: NFC-normalized, trimmed, inner whitespace collapsed. */
export function normalizeCategoryName(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** Comparison key for duplicate detection (case-insensitive, whitespace-normalized). */
export function categoryNameKey(value: string): string {
  return normalizeCategoryName(value).toLowerCase();
}

function toCategoryDto(
  row: {
    id: string;
    name: string;
    parentId: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  recipeCount: number,
  subtreeRecipeCount: number,
  subfolderCount: number,
): CategoryDto {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parentId,
    recipeCount,
    subtreeRecipeCount,
    subfolderCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Folders of one owner, with direct and subtree library recipe counts, sorted by name. */
export async function listCategories(ownerId: string): Promise<CategoryDto[]> {
  const [rows, counts] = await Promise.all([
    prisma.recipeCategory.findMany({
      where: { ownerId },
      select: { id: true, name: true, parentId: true, createdAt: true, updatedAt: true },
    }),
    prisma.recipe.groupBy({
      by: ["categoryId"],
      where: {
        // Count every recipe filed in this owner's folders, including recipes that other users
        // added to a folder shared with them.
        category: { ownerId },
        deletedAt: null,
        status: { not: "ARCHIVED" },
        categoryId: { not: null },
      },
      _count: { _all: true },
    }),
  ]);

  const countByCategory = new Map<string, number>();
  for (const entry of counts) {
    if (entry.categoryId !== null) countByCategory.set(entry.categoryId, entry._count._all);
  }

  return rows
    .map((row) => {
      const subtree = descendantCategoryIds(rows, row.id);
      let subtreeRecipeCount = 0;
      for (const id of subtree) subtreeRecipeCount += countByCategory.get(id) ?? 0;

      return toCategoryDto(
        row,
        countByCategory.get(row.id) ?? 0,
        subtreeRecipeCount,
        subtree.size - 1,
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
}

/** Owner-scoped exact-name lookup across all of the owner's folders (case/whitespace-normalized). */
async function findCategoryByName(
  ownerId: string,
  name: string,
): Promise<{ id: string; name: string } | null> {
  const key = categoryNameKey(name);
  const rows = await prisma.recipeCategory.findMany({
    where: { ownerId },
    select: { id: true, name: true },
  });

  return rows.find((row) => categoryNameKey(row.name) === key) ?? null;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Finds a folder by name or creates it. Used by the recipe form, where "put it in an existing
 * folder" and "add it to a new folder" are one free-text field. Reusing an existing folder keeps
 * two recipes typed with the same name in the same folder instead of failing on a duplicate.
 */
export async function findOrCreateCategoryId(
  ownerId: string,
  rawName: string,
  parentId: string | null = null,
): Promise<string> {
  if (parentId !== null && !(await categoryExistsForOwner(ownerId, parentId))) {
    throw new Error("CATEGORY_NOT_FOUND");
  }

  const name = normalizeCategoryName(rawName);
  const existing = await findCategoryByName(ownerId, name);
  if (existing) return existing.id;

  try {
    const created = await prisma.recipeCategory.create({
      data: { ownerId, name, parentId },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const raced = await findCategoryByName(ownerId, name);
    if (raced) return raced.id;
    throw error;
  }
}

/**
 * Creates a folder (optionally inside a parent folder). Throws `CATEGORY_NAME_TAKEN` when the
 * owner already has any folder with this name (regardless of parent) and `CATEGORY_NOT_FOUND`
 * for a foreign/unknown parent.
 */
export async function createCategory(
  ownerId: string,
  rawName: string,
  parentId: string | null = null,
): Promise<CategoryOptionDto> {
  if (parentId !== null && !(await categoryExistsForOwner(ownerId, parentId))) {
    throw new Error("CATEGORY_NOT_FOUND");
  }

  const name = normalizeCategoryName(rawName);
  if (await findCategoryByName(ownerId, name)) throw new Error("CATEGORY_NAME_TAKEN");

  try {
    return await prisma.recipeCategory.create({
      data: { ownerId, name, parentId },
      select: { id: true, name: true, parentId: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw new Error("CATEGORY_NAME_TAKEN");
    throw error;
  }
}

/** Renames an owned folder. Throws `CATEGORY_NOT_FOUND` / `CATEGORY_NAME_TAKEN`. */
export async function renameCategory(
  ownerId: string,
  id: string,
  rawName: string,
): Promise<CategoryOptionDto> {
  const existing = await prisma.recipeCategory.findFirst({
    where: { id, ownerId },
    select: { id: true },
  });
  if (!existing) throw new Error("CATEGORY_NOT_FOUND");

  const name = normalizeCategoryName(rawName);
  const duplicate = await findCategoryByName(ownerId, name);
  if (duplicate && duplicate.id !== id) throw new Error("CATEGORY_NAME_TAKEN");

  try {
    return await prisma.recipeCategory.update({
      where: { id },
      data: { name },
      select: { id: true, name: true, parentId: true },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw new Error("CATEGORY_NAME_TAKEN");
    throw error;
  }
}

/**
 * Moves an owned folder (with its whole subtree) to another parent, or to the top level when
 * `parentId` is `null`. Throws `CATEGORY_NOT_FOUND` when the folder or the chosen parent is not
 * owned by `ownerId`, and `CATEGORY_MOVE_INVALID` when the target is the folder itself or one of
 * its descendants (which would create a cycle).
 */
export async function moveCategory(
  ownerId: string,
  id: string,
  parentId: string | null,
): Promise<CategoryOptionDto> {
  const rows = await prisma.recipeCategory.findMany({
    where: { ownerId },
    select: { id: true, name: true, parentId: true },
  });
  const moving = rows.find((row) => row.id === id);
  if (!moving) throw new Error("CATEGORY_NOT_FOUND");

  if (parentId !== null) {
    if (!rows.some((row) => row.id === parentId)) throw new Error("CATEGORY_NOT_FOUND");
    if (descendantCategoryIds(rows, id).has(parentId)) {
      throw new Error("CATEGORY_MOVE_INVALID");
    }
  }

  return prisma.recipeCategory.update({
    where: { id },
    data: { parentId },
    select: { id: true, name: true, parentId: true },
  });
}

export type DeleteCategoryMode = "unfile" | "move";

export type DeleteCategoryOptions = {
  /** `unfile` (default) keeps recipes without a folder; `move` files them into `targetCategoryId`. */
  mode?: DeleteCategoryMode;
  targetCategoryId?: string | null;
};

export type DeleteCategoryResult = {
  name: string;
  /** The folder itself plus every deleted subfolder. */
  deletedFolderCount: number;
  /** Recipes whose folder changed (all recipes in the subtree, including trashed/archived). */
  movedRecipes: number;
  /** `null` when recipes were unfiled. */
  movedTo: CategoryOptionDto | null;
};

/**
 * Deletes an owned folder and every subfolder under it. Recipes in the whole subtree are never
 * deleted: with `mode: "move"` they are filed into `targetCategoryId` (which must be an owned
 * folder outside the deleted subtree), otherwise they are unfiled. Returns the deleted folder
 * name + what happened to the recipes, or `null` when the folder does not exist / is foreign.
 */
export async function deleteCategoryWithOptions(
  ownerId: string,
  id: string,
  options: DeleteCategoryOptions = {},
): Promise<DeleteCategoryResult | null> {
  const rows = await prisma.recipeCategory.findMany({
    where: { ownerId },
    select: { id: true, name: true, parentId: true },
  });
  const target = rows.find((row) => row.id === id);
  if (!target) return null;

  const subtree = descendantCategoryIds(rows, id);
  const subtreeIds = [...subtree];

  // Includes recipes that other users added to a shared folder in this subtree.
  const affectedRecipes = await prisma.recipe.count({
    where: { categoryId: { in: subtreeIds } },
  });

  const mode: DeleteCategoryMode = options.mode ?? "unfile";
  let movedTo: CategoryOptionDto | null = null;

  if (mode === "move") {
    if (!options.targetCategoryId) throw new Error("CATEGORY_TARGET_REQUIRED");
    if (subtree.has(options.targetCategoryId)) throw new Error("CATEGORY_TARGET_INVALID");
    const found = rows.find((row) => row.id === options.targetCategoryId);
    if (!found) throw new Error("CATEGORY_TARGET_INVALID");
    movedTo = { id: found.id, name: found.name, parentId: found.parentId };
  }

  await prisma.$transaction([
    ...(affectedRecipes > 0
      ? [
          prisma.recipe.updateMany({
            where: { categoryId: { in: subtreeIds } },
            data: { categoryId: mode === "move" ? movedTo!.id : null },
          }),
        ]
      : []),
    prisma.recipeCategory.deleteMany({ where: { ownerId, id: { in: subtreeIds } } }),
  ]);

  return {
    name: target.name,
    deletedFolderCount: subtreeIds.length,
    movedRecipes: affectedRecipes,
    movedTo,
  };
}

/**
 * Backwards-compatible delete: deletes the folder subtree and unfiles its recipes. Returns the
 * deleted name, or `null` when the folder does not exist / belongs to someone else.
 */
export async function deleteCategory(ownerId: string, id: string): Promise<string | null> {
  const result = await deleteCategoryWithOptions(ownerId, id);
  return result?.name ?? null;
}

/** True when the folder exists and belongs to the owner. */
export async function categoryExistsForOwner(ownerId: string, id: string): Promise<boolean> {
  const category = await prisma.recipeCategory.findFirst({
    where: { id, ownerId },
    select: { id: true },
  });
  return category !== null;
}

/** Owner-scoped lookup of one folder. */
export async function getCategory(
  ownerId: string,
  id: string,
): Promise<CategoryOptionDto | null> {
  return prisma.recipeCategory.findFirst({
    where: { id, ownerId },
    select: { id: true, name: true, parentId: true },
  });
}

/**
 * Files many owned recipes into one folder (or unfiles them when `categoryId` is null).
 * Foreign recipe ids are ignored by the owner-scoped update; a foreign/unknown folder id is
 * rejected so a forged request can never point recipes at someone else's folder.
 * Returns the number of recipes actually updated.
 */
export async function assignRecipesToCategory(
  ownerId: string,
  recipeIds: string[],
  categoryId: string | null,
): Promise<number> {
  if (recipeIds.length === 0) return 0;

  if (categoryId !== null && !(await categoryAccessibleForUser(ownerId, categoryId))) {
    throw new Error("CATEGORY_NOT_FOUND");
  }

  const result = await prisma.recipe.updateMany({
    where: { ownerId, id: { in: recipeIds } },
    data: { categoryId },
  });
  return result.count;
}

// ---------------------------------------------------------------------------
// Folder sharing
// ---------------------------------------------------------------------------

export type SharedCategoryDto = CategoryDto & {
  owner: { id: string; username: string; displayName: string };
  /** The shared folder this entry is reachable through. */
  shareRootId: string;
  includeSubfolders: boolean;
};

export type CategoryShareDto = {
  id: string;
  categoryId: string;
  includeSubfolders: boolean;
  user: { id: string; username: string; displayName: string; email: string };
  createdAt: string;
};

export type CategorySelectOption = {
  id: string;
  name: string;
  parentId: string | null;
  /** Pre-indented label (shared folders get an owner marker in the UI). */
  label: string;
  isShared: boolean;
  sharedBy: string | null;
};

export type ShareCategoryResult =
  | { ok: true; shared: number; updated: number; skippedSelf: boolean }
  | {
      ok: false;
      reason: "notFound" | "noEmails" | "unknownEmails" | "onlySelf";
      unknownEmails?: string[];
    };

/**
 * Ids of every folder shared with `userId` (direct shares plus descendants when the grant
 * includes subfolders). Used by the library/recipe read paths.
 */
export async function sharedCategoryIdsForUser(userId: string): Promise<Set<string>> {
  const shares = await prisma.categoryShare.findMany({
    where: { userId },
    select: {
      categoryId: true,
      includeSubfolders: true,
      // The owner id arrives with the share, so the share root lookup is not a separate round trip.
      category: { select: { ownerId: true } },
    },
  });
  if (shares.length === 0) return new Set();

  const ownerIds = [...new Set(shares.map((share) => share.category.ownerId))];
  const ownerCategories = await prisma.recipeCategory.findMany({
    where: { ownerId: { in: ownerIds } },
    select: { id: true, name: true, parentId: true },
  });

  const ids = new Set<string>();
  for (const share of shares) {
    ids.add(share.categoryId);
    if (share.includeSubfolders) {
      for (const id of descendantCategoryIds(ownerCategories, share.categoryId)) ids.add(id);
    }
  }
  return ids;
}

/** Folder ids the user can access: their own folders plus every folder shared with them. */
export async function accessibleCategoryIdsForUser(userId: string): Promise<Set<string>> {
  const [owned, shared] = await Promise.all([
    prisma.recipeCategory.findMany({ where: { ownerId: userId }, select: { id: true } }),
    sharedCategoryIdsForUser(userId),
  ]);
  const ids = new Set(shared);
  for (const category of owned) ids.add(category.id);
  return ids;
}

type CategoryTreeRow = {
  id: string;
  name: string;
  parentId: string | null;
  ownerId: string;
};

type SharedCategoryTreeRow = CategoryTreeRow & {
  owner: { displayName: string };
};

type CategoryAccessData = {
  own: CategoryTreeRow[];
  shares: Array<{ categoryId: string; includeSubfolders: boolean; ownerId: string }>;
  sharedRows: SharedCategoryTreeRow[];
};

/**
 * Folder-access context shared by the library query and the folder dropdown in the same render.
 * Memoized per request (React `cache`) so the own-folder/share lookups happen once instead of
 * once per caller.
 */
const loadCategoryAccess = cache(async (userId: string): Promise<CategoryAccessData> => {
  const [own, shares] = await Promise.all([
    prisma.recipeCategory.findMany({
      where: { ownerId: userId },
      select: { id: true, name: true, parentId: true, ownerId: true },
    }),
    prisma.categoryShare.findMany({
      where: { userId },
      select: {
        categoryId: true,
        includeSubfolders: true,
        // The owner id arrives with the share, so the share root lookup is not a separate round trip.
        category: { select: { ownerId: true } },
      },
    }),
  ]);

  const normalizedShares = shares.map((share) => ({
    categoryId: share.categoryId,
    includeSubfolders: share.includeSubfolders,
    ownerId: share.category.ownerId,
  }));
  const ownerIds = [...new Set(normalizedShares.map((share) => share.ownerId))];
  const sharedRows =
    ownerIds.length === 0
      ? []
      : await prisma.recipeCategory.findMany({
          where: { ownerId: { in: ownerIds } },
          select: {
            id: true,
            name: true,
            parentId: true,
            ownerId: true,
            owner: { select: { displayName: true } },
          },
        });

  return { own, shares: normalizedShares, sharedRows };
});

/**
 * Access + hierarchy context for the library. Returns the accessible folder ids and the
 * category rows of every owner involved, so descendant filters can be resolved.
 */
export async function accessibleCategoryContextForUser(userId: string): Promise<{
  ids: Set<string>;
  rows: Array<{ id: string; name: string; parentId: string | null; ownerId: string }>;
}> {
  const { own, shares, sharedRows } = await loadCategoryAccess(userId);
  if (shares.length === 0) {
    return { ids: new Set(own.map((row) => row.id)), rows: own };
  }

  const ids = new Set(own.map((row) => row.id));
  for (const share of shares) {
    ids.add(share.categoryId);
    if (share.includeSubfolders) {
      for (const id of descendantCategoryIds(sharedRows, share.categoryId)) ids.add(id);
    }
  }

  return { ids, rows: [...own, ...sharedRows] };
}

/** True when the user owns the folder or it was shared with them (optionally via a parent). */
export async function categoryAccessibleForUser(
  userId: string,
  categoryId: string,
): Promise<boolean> {
  const category = await prisma.recipeCategory.findUnique({
    where: { id: categoryId },
    select: { id: true, ownerId: true },
  });
  if (!category) return false;
  if (category.ownerId === userId) return true;

  return (await sharedCategoryIdsForUser(userId)).has(categoryId);
}

/** Folders shared with the user, with owner info, subtree counts, and share scope. */
export async function listSharedCategories(userId: string): Promise<SharedCategoryDto[]> {
  const shares = await prisma.categoryShare.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: {
      categoryId: true,
      includeSubfolders: true,
      category: { select: { ownerId: true } },
    },
  });
  if (shares.length === 0) return [];

  const ownerIds = [...new Set(shares.map((share) => share.category.ownerId))];
  const ownerCategories = await prisma.recipeCategory.findMany({
    where: { ownerId: { in: ownerIds } },
    select: {
      id: true,
      name: true,
      parentId: true,
      ownerId: true,
      createdAt: true,
      updatedAt: true,
      owner: { select: { id: true, username: true, displayName: true } },
    },
  });
  const byId = new Map(ownerCategories.map((row) => [row.id, row]));
  const rowsByOwner = new Map<string, typeof ownerCategories>();
  for (const row of ownerCategories) {
    const rows = rowsByOwner.get(row.ownerId) ?? [];
    rows.push(row);
    rowsByOwner.set(row.ownerId, rows);
  }

  const included = new Map<
    string,
    { shareRootId: string; includeSubfolders: boolean }
  >();
  for (const share of shares) {
    const ids = share.includeSubfolders
      ? descendantCategoryIds(ownerCategories, share.categoryId)
      : new Set([share.categoryId]);
    for (const id of ids) {
      if (!included.has(id)) {
        included.set(id, {
          shareRootId: share.categoryId,
          includeSubfolders: share.includeSubfolders,
        });
      }
    }
  }

  const accessibleIds = [...included.keys()];
  const counts = await prisma.recipe.groupBy({
    by: ["categoryId"],
    where: {
      categoryId: { in: accessibleIds },
      deletedAt: null,
      status: { not: "ARCHIVED" },
    },
    _count: { _all: true },
  });
  const countByCategory = new Map<string, number>();
  for (const entry of counts) {
    if (entry.categoryId !== null) countByCategory.set(entry.categoryId, entry._count._all);
  }

  const accessible = new Set(accessibleIds);
  const result: SharedCategoryDto[] = [];
  for (const id of accessibleIds) {
    const row = byId.get(id);
    const meta = included.get(id);
    if (!row || !meta) continue;

    const descendants = descendantCategoryIds(rowsByOwner.get(row.ownerId) ?? [], row.id);
    let subtreeRecipeCount = 0;
    let subfolderCount = 0;
    for (const descendantId of descendants) {
      if (!accessible.has(descendantId)) continue;
      if (descendantId !== row.id) subfolderCount += 1;
      subtreeRecipeCount += countByCategory.get(descendantId) ?? 0;
    }

    result.push({
      id: row.id,
      name: row.name,
      parentId: row.parentId,
      recipeCount: countByCategory.get(row.id) ?? 0,
      subtreeRecipeCount,
      subfolderCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      owner: row.owner,
      shareRootId: meta.shareRootId,
      includeSubfolders: meta.includeSubfolders,
    });
  }

  return result.sort((a, b) => a.name.localeCompare(b.name, "he"));
}

/**
 * Combined, pre-indented folder options for selects: own folders first, then shared ones.
 *
 * This intentionally reads only the folder names and owner labels — the recipe counts that
 * `listCategories`/`listSharedCategories` compute are not needed by a dropdown, and skipping
 * them removes several aggregate queries from every library page load.
 */
export async function listCategoryOptions(userId: string): Promise<CategorySelectOption[]> {
  const { own, shares, sharedRows } = await loadCategoryAccess(userId);

  const ownOptions = flattenCategoryTree(own).map((category) => ({
    id: category.id,
    name: category.name,
    parentId: category.parentId,
    label: categorySelectLabel(category.name, category.depth),
    isShared: false,
    sharedBy: null,
  }));

  if (shares.length === 0) return ownOptions;

  const included = new Set<string>();
  for (const share of shares) {
    included.add(share.categoryId);
    if (share.includeSubfolders) {
      for (const id of descendantCategoryIds(sharedRows, share.categoryId)) included.add(id);
    }
  }

  const sharedOptions = flattenCategoryTree(
    sharedRows.filter((row) => included.has(row.id)),
  ).map((category) => ({
    id: category.id,
    name: category.name,
    parentId: category.parentId,
    label: categorySelectLabel(category.name, category.depth),
    isShared: true,
    sharedBy: category.owner.displayName,
  }));

  return [...ownOptions, ...sharedOptions];
}

/** Every active share on folders owned by `ownerId` (for the share dialog). */
export async function listCategorySharesForOwner(ownerId: string): Promise<CategoryShareDto[]> {
  const rows = await prisma.categoryShare.findMany({
    where: { category: { ownerId } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      categoryId: true,
      includeSubfolders: true,
      createdAt: true,
      user: { select: { id: true, username: true, displayName: true, email: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    categoryId: row.categoryId,
    includeSubfolders: row.includeSubfolders,
    user: row.user,
    createdAt: row.createdAt.toISOString(),
  }));
}

/**
 * Shares an owned folder with existing users by email. All emails must resolve to accounts and
 * at least one recipient must not be the owner; otherwise nothing is changed. Re-sharing an
 * already-shared user updates their "include subfolders" choice.
 */
export async function shareCategoryByEmails(
  ownerId: string,
  categoryId: string,
  rawEmails: string[],
  includeSubfolders: boolean,
): Promise<ShareCategoryResult> {
  const category = await prisma.recipeCategory.findFirst({
    where: { id: categoryId, ownerId },
    select: { id: true },
  });
  if (!category) return { ok: false, reason: "notFound" };

  const emails = [
    ...new Set(rawEmails.map((email) => email.trim().toLowerCase()).filter(Boolean)),
  ];
  if (emails.length === 0) return { ok: false, reason: "noEmails" };

  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { id: true, email: true },
  });
  const found = new Set(users.map((user) => user.email));
  const unknownEmails = emails.filter((email) => !found.has(email));
  if (unknownEmails.length > 0) {
    return { ok: false, reason: "unknownEmails", unknownEmails };
  }

  const targets = users.filter((user) => user.id !== ownerId);
  if (targets.length === 0) return { ok: false, reason: "onlySelf" };

  let shared = 0;
  let updated = 0;
  for (const target of targets) {
    const existing = await prisma.categoryShare.findUnique({
      where: { categoryId_userId: { categoryId, userId: target.id } },
      select: { id: true, includeSubfolders: true },
    });
    if (existing) {
      if (existing.includeSubfolders !== includeSubfolders) {
        await prisma.categoryShare.update({
          where: { id: existing.id },
          data: { includeSubfolders },
        });
      }
      updated += 1;
    } else {
      await prisma.categoryShare.create({
        data: { categoryId, userId: target.id, includeSubfolders },
      });
      shared += 1;
    }
  }

  return {
    ok: true,
    shared,
    updated,
    skippedSelf: targets.length !== users.length,
  };
}

/** Removes one share from a folder owned by `ownerId`. Returns display info for the audit log. */
export async function removeCategoryShare(
  ownerId: string,
  shareId: string,
): Promise<{ categoryId: string; categoryName: string; userEmail: string } | null> {
  const share = await prisma.categoryShare.findFirst({
    where: { id: shareId, category: { ownerId } },
    select: {
      id: true,
      categoryId: true,
      category: { select: { name: true } },
      user: { select: { email: true } },
    },
  });
  if (!share) return null;

  await prisma.categoryShare.delete({ where: { id: share.id } });
  return {
    categoryId: share.categoryId,
    categoryName: share.category.name,
    userEmail: share.user.email,
  };
}
