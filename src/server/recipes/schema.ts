import { z } from "zod";

import { he } from "@/lib/i18n/he";

/**
 * Boundary validation for recipes and cooking attempts.
 *
 * Everything that arrives from a form, a JSON body, or (later) an AI provider is
 * validated here before it reaches the domain service. The form payload keeps numbers
 * as strings so "1/2" and "חופן" survive; conversion happens in one place.
 */

export const RECIPE_STATUSES = ["DRAFT", "NEEDS_REVIEW", "READY", "ARCHIVED"] as const;
export const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;
export const CONFIDENCES = ["HIGH", "MEDIUM", "LOW"] as const;
export const COOKING_OUTCOMES = ["SUCCESSFUL", "UNSUCCESSFUL", "MIXED", "NOT_RATED"] as const;
export const OUTCOME_FILTERS = ["all", "successful", "unsuccessful", "notTried"] as const;
export const SORT_OPTIONS = ["newest", "recentlyCooked", "title", "favorites"] as const;

export type RecipeStatusValue = (typeof RECIPE_STATUSES)[number];
export type DifficultyValue = (typeof DIFFICULTIES)[number];
export type ConfidenceValue = (typeof CONFIDENCES)[number];
export type CookingOutcomeValue = (typeof COOKING_OUTCOMES)[number];
export type OutcomeFilterValue = (typeof OUTCOME_FILTERS)[number];
export type SortOptionValue = (typeof SORT_OPTIONS)[number];

const minutesField = z
  .string()
  .trim()
  .max(10)
  .default("")
  .refine((value) => value === "" || /^\d{1,6}$/.test(value), {
    message: he.validation.minutesInvalid,
  });

const temperatureField = z
  .string()
  .trim()
  .max(20)
  .default("")
  .refine((value) => value === "" || /^\d{1,5}(?:[.,]\d{1,2})?$/.test(value), {
    message: he.validation.temperatureInvalid,
  });

export const ingredientFormSchema = z.object({
  name: z.string().trim().min(1, he.validation.ingredientNameRequired).max(200),
  quantity: z.string().trim().max(50).default(""),
  unit: z.string().trim().max(50).default(""),
  notes: z.string().trim().max(300).default(""),
  isOptional: z.boolean().default(false),
  confidence: z.enum(CONFIDENCES).nullable().default(null),
});

export const stepFormSchema = z.object({
  text: z.string().trim().min(1, he.validation.stepTextRequired).max(2000),
  durationMinutes: minutesField,
  temperatureValue: temperatureField,
  temperatureUnit: z.string().trim().max(10).default(""),
  notes: z.string().trim().max(500).default(""),
});

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export const sourceUrlField = z
  .string()
  .trim()
  .max(2000)
  .default("")
  .refine((value) => value === "" || isHttpUrl(value), { message: he.validation.sourceUrlInvalid });

export const recipeFormSchema = z.object({
  title: z.string().trim().min(1, he.validation.titleRequired).max(200, he.validation.titleTooLong),
  description: z.string().trim().max(2000, he.validation.descriptionTooLong).default(""),
  status: z.enum(RECIPE_STATUSES).default("READY"),
  language: z.string().trim().max(10).default("he"),
  prepTime: minutesField,
  cookTime: minutesField,
  totalTime: minutesField,
  servings: z.string().trim().max(30).default(""),
  difficulty: z.union([z.literal(""), z.enum(DIFFICULTIES)]).default(""),
  notes: z.string().trim().max(4000).default(""),
  sourceUrl: sourceUrlField,
  ingredients: z.array(ingredientFormSchema).max(100, he.validation.ingredientTooMany).default([]),
  steps: z.array(stepFormSchema).max(100, he.validation.stepTooMany).default([]),
});

export type RecipeFormValues = z.infer<typeof recipeFormSchema>;
export type IngredientFormValues = z.infer<typeof ingredientFormSchema>;
export type StepFormValues = z.infer<typeof stepFormSchema>;

export const cookingAttemptFormSchema = z.object({
  outcome: z.enum(COOKING_OUTCOMES).default("NOT_RATED"),
  rating: z.string().trim().max(2).default(""),
  cookedAt: z.string().trim().default(""),
  notes: z.string().trim().max(2000).default(""),
  changesMade: z.string().trim().max(2000).default(""),
});

export type CookingAttemptFormValues = z.infer<typeof cookingAttemptFormSchema>;

export const libraryQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  outcome: z.enum(OUTCOME_FILTERS).default("all"),
  sort: z.enum(SORT_OPTIONS).default("newest"),
  /** "1"/"true" -> only favorites. */
  favorites: z
    .string()
    .trim()
    .default("")
    .transform((value) => value === "1" || value.toLowerCase() === "true"),
});

export type LibraryQuery = z.infer<typeof libraryQuerySchema>;

export type ValidationIssue = { path: string; message: string };

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; issues: ValidationIssue[] };

/** Reads the JSON array hidden inputs used by the client recipe editor. */
function readJsonArray(formData: FormData, key: string): unknown {
  const raw = formData.get(key);
  if (typeof raw !== "string" || raw.trim() === "") return [];
  return JSON.parse(raw) as unknown;
}

/** A row where every user-visible field is empty is treated as "not filled in". */
function isEmptyIngredientRow(row: Record<string, unknown>): boolean {
  return ["name", "quantity", "unit", "notes"].every(
    (key) => typeof row[key] !== "string" || (row[key] as string).trim() === "",
  );
}

function isEmptyStepRow(row: Record<string, unknown>): boolean {
  return ["text", "durationMinutes", "temperatureValue", "temperatureUnit", "notes"].every(
    (key) => typeof row[key] !== "string" || (row[key] as string).trim() === "",
  );
}

function asRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null);
}

export function parseRecipeFormData(formData: FormData): ParseResult<RecipeFormValues> {
  let ingredients: unknown = [];
  let steps: unknown = [];

  try {
    ingredients = readJsonArray(formData, "ingredients");
    steps = readJsonArray(formData, "steps");
  } catch {
    return { ok: false, message: he.validation.genericError, issues: [] };
  }

  const raw = {
    title: formData.get("title") ?? "",
    description: formData.get("description") ?? "",
    status: formData.get("status") ?? "READY",
    language: formData.get("language") ?? "he",
    prepTime: formData.get("prepTime") ?? "",
    cookTime: formData.get("cookTime") ?? "",
    totalTime: formData.get("totalTime") ?? "",
    servings: formData.get("servings") ?? "",
    difficulty: formData.get("difficulty") ?? "",
    notes: formData.get("notes") ?? "",
    sourceUrl: formData.get("sourceUrl") ?? "",
    ingredients: asRows(ingredients).filter((row) => !isEmptyIngredientRow(row)),
    steps: asRows(steps).filter((row) => !isEmptyStepRow(row)),
  };

  return validate(recipeFormSchema, raw);
}

export function parseCookingAttemptFormData(formData: FormData): ParseResult<CookingAttemptFormValues> {
  const raw = {
    outcome: formData.get("outcome") ?? "NOT_RATED",
    rating: formData.get("rating") ?? "",
    cookedAt: formData.get("cookedAt") ?? "",
    notes: formData.get("notes") ?? "",
    changesMade: formData.get("changesMade") ?? "",
  };

  const result = validate(cookingAttemptFormSchema, raw);
  if (!result.ok) return result;

  const { rating, cookedAt } = result.data;
  if (rating !== "" && !/^[1-5]$/.test(rating)) {
    return { ok: false, message: he.validation.ratingInvalid, issues: [{ path: "rating", message: he.validation.ratingInvalid }] };
  }
  if (cookedAt !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(cookedAt)) {
    return { ok: false, message: he.validation.dateInvalid, issues: [{ path: "cookedAt", message: he.validation.dateInvalid }] };
  }

  return result;
}

export function parseLibraryQuery(params: {
  q?: string | string[];
  outcome?: string | string[];
  sort?: string | string[];
  favorites?: string | string[];
}): LibraryQuery {
  const first = (value: string | string[] | undefined): string | undefined =>
    Array.isArray(value) ? value[0] : value;

  // Tolerant by design: a hand-edited or stale URL must not 500 the library page.
  const rawOutcome = first(params.outcome);
  const rawSort = first(params.sort);

  const rawFavorites = (first(params.favorites) ?? "").trim().toLowerCase();

  return {
    q: (first(params.q) ?? "").trim().slice(0, 200),
    outcome: OUTCOME_FILTERS.includes(rawOutcome as OutcomeFilterValue)
      ? (rawOutcome as OutcomeFilterValue)
      : "all",
    sort: SORT_OPTIONS.includes(rawSort as SortOptionValue)
      ? (rawSort as SortOptionValue)
      : "newest",
    favorites: rawFavorites === "1" || rawFavorites === "true",
  };
}

function validate<T>(schema: z.ZodType<T>, value: unknown): ParseResult<T> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true, data: parsed.data };

  const issues: ValidationIssue[] = parsed.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));

  return {
    ok: false,
    message: issues[0]?.message ?? he.validation.genericError,
    issues,
  };
}
