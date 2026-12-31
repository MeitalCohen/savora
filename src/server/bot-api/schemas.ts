import { z } from "zod";

import { categoryNameSchema } from "@/server/categories/schema";
import {
  CONFIDENCES,
  COOKING_OUTCOMES,
  DIFFICULTIES,
  OUTCOME_FILTERS,
  RECIPE_STATUSES,
  SORT_OPTIONS,
  recipeImageDataUrlSchema,
} from "@/server/recipes/schema";
import {
  shoppingListItemFormSchema,
  shoppingListNameSchema,
} from "@/server/shopping-list/schema";

/**
 * Boundary validation for the bot HTTP API.
 *
 * Every endpoint uses the same terminology as the website: recipe "folders" (the database calls
 * them categories), ingredients, steps, and named shopping lists. The schemas accept the JSON
 * shapes an external bot (for example a Meta Muse custom connector) naturally sends and normalize
 * them into the existing domain form values.
 */

/** Accepts a JSON number or string and keeps it as the trimmed form string the domain expects. */
const numberishString = z
  .union([z.number(), z.string()])
  .nullable()
  .transform((value) => (value === null ? "" : String(value)))
  .optional();

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value ?? "")
    .optional();

export const botRecipeListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  folder: z.string().trim().max(100).optional(),
  folderId: z.string().trim().max(100).optional(),
  outcome: z.enum(OUTCOME_FILTERS).optional(),
  sort: z.enum(SORT_OPTIONS).optional(),
  favorites: z
    .string()
    .trim()
    .toLowerCase()
    .transform((value) => value === "1" || value === "true")
    .optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

export type BotRecipeListQuery = z.infer<typeof botRecipeListQuerySchema>;

const botIngredientSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    quantity: z
      .union([z.number(), z.string(), z.null()])
      .transform((value) => (value === null ? "" : String(value)))
      .optional(),
    unit: z
      .string()
      .trim()
      .max(50)
      .nullable()
      .transform((value) => value ?? "")
      .optional(),
    notes: nullableText(300),
    isOptional: z.boolean().optional(),
    confidence: z.enum(CONFIDENCES).nullable().optional(),
  })
  .transform((row) => ({
    name: row.name,
    quantity: row.quantity ?? "",
    unit: row.unit ?? "",
    notes: row.notes ?? "",
    isOptional: row.isOptional ?? false,
    confidence: row.confidence ?? null,
  }));

const botStepSchema = z
  .object({
    text: z.string().trim().min(1).max(2000),
    durationMinutes: numberishString,
    temperatureValue: numberishString,
    temperatureUnit: z
      .string()
      .trim()
      .max(10)
      .nullable()
      .transform((value) => value ?? "")
      .optional(),
    notes: nullableText(500),
  })
  .transform((row) => ({
    text: row.text,
    durationMinutes: row.durationMinutes ?? "",
    temperatureValue: row.temperatureValue ?? "",
    temperatureUnit: row.temperatureUnit ?? "",
    notes: row.notes ?? "",
  }));

/**
 * Partial recipe edit. Only the keys present are changed; ingredients and steps, when present,
 * replace the whole array (same rule as the website editor). `folderId` moves the recipe to an
 * existing folder (null/"" unfiles it); `folderName` creates/reuses a folder by name and wins.
 */
export const botRecipeUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: nullableText(2000),
  status: z.enum(RECIPE_STATUSES).optional(),
  language: z.string().trim().max(10).optional(),
  prepTimeMinutes: numberishString,
  cookTimeMinutes: numberishString,
  totalTimeMinutes: numberishString,
  servings: numberishString,
  difficulty: z
    .union([z.enum(DIFFICULTIES), z.literal(""), z.null()])
    .transform((value) => value ?? "")
    .optional(),
  notes: nullableText(4000),
  sourceUrl: nullableText(2000),
  /** Optional dish photo as a base64 data URL. `null`/empty removes it; omitted leaves it as is. */
  image: recipeImageDataUrlSchema.nullable().optional(),
  folderId: z.string().trim().max(100).nullable().optional(),
  folderName: z.string().trim().min(1).max(60).optional(),
  favorite: z.boolean().optional(),
  ingredients: z.array(botIngredientSchema).max(100).optional(),
  steps: z.array(botStepSchema).max(100).optional(),
});

export type BotRecipeUpdate = z.infer<typeof botRecipeUpdateSchema>;

export const botCookingAttemptSchema = z.object({
  outcome: z.enum(COOKING_OUTCOMES).optional(),
  rating: z.union([z.number(), z.string()]).nullable().optional(),
  cookedAt: z.string().trim().max(40).optional(),
  notes: nullableText(2000),
  changesMade: nullableText(2000),
});

export type BotCookingAttemptInput = z.infer<typeof botCookingAttemptSchema>;

export const botFolderCreateSchema = z.object({
  name: categoryNameSchema,
  parentId: z.string().trim().max(100).nullable().optional(),
});

export const botFolderListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
});

export const botShoppingListNameSchema = z.object({
  name: shoppingListNameSchema,
});

export const botShoppingListItemSchema = shoppingListItemFormSchema;

export const botShoppingListItemUpdateSchema = z.object({
  isChecked: z.boolean(),
});

export const botShoppingListClearSchema = z.object({
  checkedOnly: z.boolean().optional(),
});

export const botRecipeIdSchema = z.object({
  recipeId: z.string().trim().min(1).max(200).optional(),
  recipe_id: z.string().trim().min(1).max(200).optional(),
});
