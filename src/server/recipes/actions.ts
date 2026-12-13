"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { he } from "@/lib/i18n/he";
import { parseDateInput } from "@/lib/dates";
import { requireUser } from "@/server/auth/current-user";

import {
  parseCookingAttemptFormData,
  parseRecipeFormData,
  type ValidationIssue,
} from "./schema";
import {
  addCookingAttempt,
  createRecipe,
  deleteRecipe,
  setRecipeFavorite,
  updateRecipe,
} from "./service";

export type RecipeFormState = { message: string; issues: ValidationIssue[] } | null;

function toErrorState(message: string, issues: ValidationIssue[] = []): RecipeFormState {
  return { message, issues };
}

export async function createRecipeAction(
  _previousState: RecipeFormState,
  formData: FormData,
): Promise<RecipeFormState> {
  const user = await requireUser();
  const parsed = parseRecipeFormData(formData);

  if (!parsed.ok) return toErrorState(parsed.message, parsed.issues);

  const recipeId = await createRecipe(user.id, parsed.data);

  revalidatePath("/");
  redirect(`/recipes/${recipeId}`);
}

export async function updateRecipeAction(
  _previousState: RecipeFormState,
  formData: FormData,
): Promise<RecipeFormState> {
  const user = await requireUser();
  const recipeId = formData.get("id");

  if (typeof recipeId !== "string" || recipeId === "") {
    return toErrorState(he.validation.genericError);
  }

  const parsed = parseRecipeFormData(formData);
  if (!parsed.ok) return toErrorState(parsed.message, parsed.issues);

  try {
    await updateRecipe(user.id, recipeId, parsed.data);
  } catch (error) {
    if (error instanceof Error && error.message === "RECIPE_NOT_FOUND") {
      return toErrorState(he.errors.notFoundBody);
    }
    throw error;
  }

  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
  redirect(`/recipes/${recipeId}`);
}

/** Star / unstar from the library cards or the recipe page. Stays on the page. */
export async function toggleFavoriteAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeId = formData.get("id");
  const next = formData.get("next");

  if (typeof recipeId !== "string" || recipeId === "" || (next !== "0" && next !== "1")) return;

  const updated = await setRecipeFavorite(user.id, recipeId, next === "1");
  if (!updated) return;

  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

export async function deleteRecipeAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeId = formData.get("id");
  if (typeof recipeId !== "string" || recipeId === "") return;

  await deleteRecipe(user.id, recipeId);

  revalidatePath("/");
  redirect("/");
}

export async function addCookingAttemptAction(
  _previousState: RecipeFormState,
  formData: FormData,
): Promise<RecipeFormState> {
  const user = await requireUser();
  const recipeId = formData.get("recipeId");

  if (typeof recipeId !== "string" || recipeId === "") {
    return toErrorState(he.validation.genericError);
  }

  const parsed = parseCookingAttemptFormData(formData);
  if (!parsed.ok) return toErrorState(parsed.message, parsed.issues);

  const cookedAt = parsed.data.cookedAt === "" ? new Date() : parseDateInput(parsed.data.cookedAt);
  if (!cookedAt) return toErrorState(he.validation.dateInvalid);

  try {
    await addCookingAttempt(user.id, recipeId, parsed.data, cookedAt);
  } catch (error) {
    if (error instanceof Error && error.message === "RECIPE_NOT_FOUND") {
      return toErrorState(he.errors.notFoundBody);
    }
    throw error;
  }

  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);

  return { message: he.cooked.success, issues: [] };
}
