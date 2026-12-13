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
  approveRecipe,
  createRecipe,
  purgeRecipe,
  restoreRecipe,
  setRecipeFavorite,
  trashRecipe,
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

/** Confirms a draft/needs-review recipe as ready, straight from its page. */
export async function approveRecipeAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeId = formData.get("id");
  if (typeof recipeId !== "string" || recipeId === "") return;

  const approved = await approveRecipe(user.id, recipeId);
  if (!approved) redirect(`/recipes/${recipeId}`);

  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
  // Distinct URL so the router renders the confirmed state (and shows the notice).
  redirect(`/recipes/${recipeId}?approved=1`);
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

/**
 * Moves a recipe to the trash (reversible for the retention window). Permanent removal is a
 * separate, explicit step so a mis-tap never destroys cooking history.
 */
export async function trashRecipeAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeId = formData.get("id");
  if (typeof recipeId !== "string" || recipeId === "") return;

  await trashRecipe(user.id, recipeId);

  revalidatePath("/");
  revalidatePath("/trash");
  revalidatePath(`/recipes/${recipeId}`);
  redirect("/");
}

export async function restoreRecipeAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeId = formData.get("id");
  if (typeof recipeId !== "string" || recipeId === "") return;

  const restored = await restoreRecipe(user.id, recipeId);
  if (!restored) redirect("/trash");

  revalidatePath("/");
  revalidatePath("/trash");
  revalidatePath(`/recipes/${recipeId}`);
  // A distinct URL guarantees a fresh render: redirecting to the page the user is already on
  // can reuse the cached (trashed) tree.
  redirect(`/recipes/${recipeId}?restored=1`);
}

export async function purgeRecipeAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const recipeId = formData.get("id");
  if (typeof recipeId !== "string" || recipeId === "") return;

  await purgeRecipe(user.id, recipeId);

  revalidatePath("/");
  revalidatePath("/trash");
  redirect("/trash");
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
