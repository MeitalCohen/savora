import { z } from "zod";

import { he } from "@/lib/i18n/he";

/**
 * Boundary validation for shopping lists and their items.
 *
 * The quantity is kept as the raw string the user typed ("2", "1/2", "חופן"); the service parses
 * it with the same rules as recipe ingredients, so an unknown amount stays unknown.
 */

/** Defensive cap: a hand-crafted POST must not be able to copy an unbounded number of recipes. */
export const MAX_RECIPES_PER_EXPORT = 100;
/** Keeps list names readable in the nav and in a sticky-bar select. */
export const MAX_LIST_NAME_LENGTH = 80;

export const shoppingListItemFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, he.shoppingList.nameRequired)
    .max(200, he.shoppingList.nameTooLong),
  quantity: z.string().trim().max(50).default(""),
  unit: z.string().trim().max(50).default(""),
  /** Empty means a general item that belongs to no recipe. */
  recipeId: z.string().trim().max(100).default(""),
});

export type ShoppingListItemFormValues = z.infer<typeof shoppingListItemFormSchema>;

export const shoppingListNameSchema = z
  .string()
  .trim()
  .min(1, he.shoppingList.listNameRequired)
  .max(MAX_LIST_NAME_LENGTH, he.shoppingList.listNameTooLong);

export type ShoppingListNameFormValues = { name: string };

export type ShoppingListValidationIssue = { path: string; message: string };

export type ShoppingListParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; issues: ShoppingListValidationIssue[] };

export function parseShoppingListItemFormData(
  formData: FormData,
): ShoppingListParseResult<ShoppingListItemFormValues> {
  const raw = {
    name: formData.get("name") ?? "",
    quantity: formData.get("quantity") ?? "",
    unit: formData.get("unit") ?? "",
    recipeId: formData.get("recipeId") ?? "",
  };

  const parsed = shoppingListItemFormSchema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };

  return invalid(parsed.error.issues);
}

export function parseShoppingListNameFormData(
  formData: FormData,
): ShoppingListParseResult<ShoppingListNameFormValues> {
  const parsed = shoppingListNameSchema.safeParse(formData.get("name") ?? "");
  if (parsed.success) return { ok: true, data: { name: parsed.data } };

  return invalid(parsed.error.issues);
}

/**
 * Reads the export target: `null` means "create a new list", otherwise the id of an existing one.
 *
 * The id is deliberately untrusted here; the service scopes the lookup by owner, so a forged id
 * simply resolves to nothing.
 */
export function parseShoppingListTarget(formData: FormData): string | null {
  const raw = formData.get("listId");
  if (typeof raw !== "string") return null;

  const value = raw.trim();
  if (value === "" || value === "new") return null;
  return value.slice(0, 100);
}

/** Name typed in the export bar. Optional there: blank means "use the generated default". */
export function parseOptionalListName(formData: FormData): string {
  const raw = formData.get("listName");
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, MAX_LIST_NAME_LENGTH);
}

/** Reads the repeated `recipeIds` fields of the library selection form. */
export function parseSelectedRecipeIds(formData: FormData): string[] {
  const ids = formData
    .getAll("recipeIds")
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => value !== "");

  return [...new Set(ids)].slice(0, MAX_RECIPES_PER_EXPORT);
}

/** Reads `recipeIds` from the add page URL (`?recipeIds=a&recipeIds=b` or comma-separated). */
export function parseRecipeIdsQuery(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value : value ? [value] : [];
  const ids = raw
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");

  return [...new Set(ids)].slice(0, MAX_RECIPES_PER_EXPORT);
}

function invalid(issues: z.ZodIssue[]): {
  ok: false;
  message: string;
  issues: ShoppingListValidationIssue[];
} {
  const mapped: ShoppingListValidationIssue[] = issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));

  return {
    ok: false,
    message: mapped[0]?.message ?? he.validation.genericError,
    issues: mapped,
  };
}
