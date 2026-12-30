import { z } from "zod";

import { NEW_CATEGORY_VALUE } from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import { emailSchema } from "@/server/auth/schema";

/**
 * Boundary validation for user-defined recipe categories ("folders").
 *
 * Category names are plain free text; the service normalizes whitespace and enforces that a name
 * is unique per owner before it ever reaches the database.
 */

/** Keeps folder names readable in cards, selects, and chips. */
export const MAX_CATEGORY_NAME_LENGTH = 60;

export const categoryNameSchema = z
  .string()
  .trim()
  .min(1, he.categories.nameRequired)
  .max(MAX_CATEGORY_NAME_LENGTH, he.categories.nameTooLong);

export type CategoryValidationIssue = { path: string; message: string };

export type CategoryParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; issues: CategoryValidationIssue[] };

export function parseCategoryNameFormData(formData: FormData): CategoryParseResult<{ name: string }> {
  const parsed = categoryNameSchema.safeParse(formData.get("name") ?? "");
  if (parsed.success) return { ok: true, data: { name: parsed.data } };

  const issues: CategoryValidationIssue[] = parsed.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));

  return {
    ok: false,
    message: issues[0]?.message ?? he.categories.nameRequired,
    issues,
  };
}

/** Reads the optional parent folder id from the create-folder form (empty = top level). */
export function parseCategoryParentId(formData: FormData): string | null {
  const raw = formData.get("parentId");
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return value === "" ? null : value.slice(0, 100);
}

export type MoveCategoryFormValues = {
  id: string;
  /** New parent folder id; `null` moves the folder to the top level. */
  parentId: string | null;
};

/** Reads the move-folder popup: the folder to move and its new parent. */
export function parseMoveCategoryFormData(
  formData: FormData,
): CategoryParseResult<MoveCategoryFormValues> {
  const rawId = formData.get("id");
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (id === "") return invalid("id", he.categories.notFound);

  return {
    ok: true,
    data: { id: id.slice(0, 100), parentId: parseCategoryParentId(formData) },
  };
}

export type DeleteCategoryFormValues = {
  id: string;
  mode: "unfile" | "move";
  /** Required when `mode` is `move`, ignored otherwise. */
  targetCategoryId: string | null;
};

/** Reads the delete-folder popup: where the affected recipes should go. */
export function parseDeleteCategoryFormData(
  formData: FormData,
): CategoryParseResult<DeleteCategoryFormValues> {
  const rawId = formData.get("id");
  const id = typeof rawId === "string" ? rawId.trim() : "";
  if (id === "") return invalid("id", he.categories.notFound);

  const mode = formData.get("mode") === "move" ? "move" : "unfile";
  const rawTarget = formData.get("targetCategoryId");
  const target = typeof rawTarget === "string" ? rawTarget.trim() : "";

  if (mode === "move" && target === "") {
    return invalid("targetCategoryId", he.categories.deleteTargetRequired);
  }

  return {
    ok: true,
    data: {
      id: id.slice(0, 100),
      mode,
      targetCategoryId: mode === "move" ? target.slice(0, 100) : null,
    },
  };
}

export const MAX_SHARE_EMAILS = 20;

export type ShareCategoryFormValues = {
  categoryId: string;
  emails: string[];
  includeSubfolders: boolean;
};

/** Reads the share-folder popup: one or more recipient emails + whether subfolders are included. */
export function parseShareCategoryFormData(
  formData: FormData,
): CategoryParseResult<ShareCategoryFormValues> {
  const rawId = formData.get("categoryId");
  const categoryId = typeof rawId === "string" ? rawId.trim() : "";
  if (categoryId === "") return invalid("categoryId", he.categories.notFound);

  const rawEmails = formData.get("emails");
  const text = typeof rawEmails === "string" ? rawEmails : "";
  const emails = [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value !== ""),
    ),
  ];

  if (emails.length === 0) return invalid("emails", he.categories.shareNoEmails);
  if (emails.length > MAX_SHARE_EMAILS) {
    return invalid("emails", he.categories.shareTooManyEmails);
  }

  const invalidEmails = emails.filter((email) => !emailSchema.safeParse(email).success);
  if (invalidEmails.length > 0) {
    return invalid("emails", he.categories.shareInvalidEmails(invalidEmails.join(", ")));
  }

  return {
    ok: true,
    data: {
      categoryId: categoryId.slice(0, 100),
      emails,
      includeSubfolders: formData.get("includeSubfolders") === "1",
    },
  };
}

/** Defensive cap: a hand-crafted POST must not move an unbounded number of recipes at once. */
export const MAX_RECIPES_PER_MOVE = 200;

export type MoveRecipesFormValues = {
  recipeIds: string[];
  /** Existing folder id, or empty when a new folder name is supplied / unfiling. */
  categoryId: string;
  /** New folder name typed in the popup; wins over `categoryId` when present. */
  newCategoryName: string;
};

/**
 * Reads the bulk "move selected recipes to a folder" popup. Mirrors the recipe editor: choosing
 * "new folder" requires a name, and anything else is either an existing folder id or unfiling.
 */
export function parseMoveRecipesFormData(
  formData: FormData,
): CategoryParseResult<MoveRecipesFormValues> {
  const recipeIds = [
    ...new Set(
      formData
        .getAll("recipeIds")
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter((value) => value !== ""),
    ),
  ].slice(0, MAX_RECIPES_PER_MOVE);

  if (recipeIds.length === 0) {
    return invalid("recipeIds", he.categories.moveNoSelection);
  }

  const rawCategoryChoice = formData.get("categoryId");
  const categoryChoice = typeof rawCategoryChoice === "string" ? rawCategoryChoice.trim() : "";
  const rawNewCategoryName = formData.get("newCategoryName");
  const rawNewName = typeof rawNewCategoryName === "string" ? rawNewCategoryName.trim() : "";
  const chosenNew = categoryChoice === NEW_CATEGORY_VALUE;

  if (chosenNew && rawNewName === "") {
    return invalid("newCategoryName", he.categories.nameRequired);
  }
  if (rawNewName.length > MAX_CATEGORY_NAME_LENGTH) {
    return invalid("newCategoryName", he.categories.nameTooLong);
  }

  return {
    ok: true,
    data: {
      recipeIds,
      categoryId: chosenNew ? "" : categoryChoice.slice(0, 100),
      newCategoryName: chosenNew ? rawNewName : "",
    },
  };
}

function invalid(path: string, message: string): CategoryParseResult<never> {
  return { ok: false, message, issues: [{ path, message }] };
}
