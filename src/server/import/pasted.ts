import { prisma } from "@/server/db";
import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import { RecipeImageError } from "@/server/recipes/image";
import type { RecipeFormValues } from "@/server/recipes/schema";
import { createRecipe } from "@/server/recipes/service";

import { parseRecipeCaption } from "./caption-parser";
import { validateImportUrl } from "./url-guard";

/**
 * Import a recipe from text the user pasted themselves.
 *
 * Why this exists: a recipe often lives in a comment (or a nested reply) rather than in the
 * post caption, and Facebook only server-renders a handful of top comments to anonymous clients.
 * The pipeline now looks for the post author's visible comments (and links in them) before giving
 * up, but the full thread still needs an authorized API or the owner's own copy-paste — which this
 * project deliberately does not automate (ADR 0003). So the compliant flow remains: the user copies
 * the comment and pastes it here, and the same deterministic caption parser turns it into a draft.
 *
 * Provenance is kept: the pasted text is stored as evidence on the recipe, and when a post URL is
 * supplied the source row is recorded as a COMMENT of that post.
 */

export type PastedImportResult =
  | { ok: true; recipeId: string }
  | { ok: false; message: string };

const MIN_LENGTH = 20;
const MAX_LENGTH = 20_000;

export async function importPastedRecipe(input: {
  ownerId: string;
  text: string;
  sourceUrl?: string;
  /** Optional dish photo as a base64 data URL (resized and stored by the recipe service). */
  image?: string;
}): Promise<PastedImportResult> {
  const text = input.text.trim();
  if (text.length < MIN_LENGTH) return { ok: false, message: he.import.pasteTooShort };
  if (text.length > MAX_LENGTH) return { ok: false, message: he.import.pasteTooLong };

  const rawUrl = (input.sourceUrl ?? "").trim();
  let sourceUrl = "";
  if (rawUrl !== "") {
    const validated = validateImportUrl(rawUrl);
    if (!validated.ok) return { ok: false, message: he.validation.sourceUrlInvalid };
    sourceUrl = validated.url.toString();
  }

  const parsed = parseRecipeCaption(text);
  const firstLine = text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
  const title = (parsed?.title ?? firstLine).slice(0, 200) || "מתכון מייבוא";

  const values: RecipeFormValues = parsed
    ? {
        title: parsed.title !== "" ? parsed.title : title,
        description: parsed.description,
        status: "NEEDS_REVIEW",
        language: parsed.language,
        prepTime: "",
        cookTime: "",
        totalTime: "",
        servings: "",
        difficulty: "",
        notes: "",
        sourceUrl,
        imageData: (input.image ?? "").trim(),
        removeImage: false,
        categoryId: "",
        newCategoryName: "",
        ingredients: parsed.ingredients,
        steps: parsed.steps,
      }
    : {
        title,
        description: "",
        status: "NEEDS_REVIEW",
        language: /[\u0590-\u05ff]/.test(text) ? "he" : "en",
        prepTime: "",
        cookTime: "",
        totalTime: "",
        servings: "",
        difficulty: "",
        // Nothing parsable: keep the pasted text verbatim so no content is lost.
        notes: text.slice(0, 4000),
        sourceUrl,
        imageData: (input.image ?? "").trim(),
        removeImage: false,
        categoryId: "",
        newCategoryName: "",
        ingredients: [],
        steps: [],
      };

  let recipeId: string;
  try {
    recipeId = await createRecipe(input.ownerId, values);
  } catch (error) {
    if (error instanceof RecipeImageError) {
      return {
        ok: false,
        message: error.code === "IMAGE_TOO_LARGE" ? he.validation.imageTooLarge : he.validation.imageInvalid,
      };
    }
    throw error;
  }

  await logActivity({
    userId: input.ownerId,
    action: "RECIPE_CREATED",
    targetType: "recipe",
    targetId: recipeId,
    targetLabel: values.title,
    metadata: { method: "PASTED" },
  });

  await prisma.recipe.update({
    where: { id: recipeId },
    data: {
      extractionJson: JSON.stringify({
        method: "PASTED_COMMENT",
        sourceUrl: sourceUrl === "" ? null : sourceUrl,
        warnings: parsed?.warnings ?? ["no_sections_detected"],
        sections: parsed?.sections ?? [],
        textExcerpt: text.slice(0, 2_000),
      }),
    },
  });

  // A pasted recipe came from a comment, not from a webpage.
  if (sourceUrl !== "") {
    await prisma.recipeSource.updateMany({
      where: { recipeId },
      data: { sourceType: "COMMENT", sourceTitle: title, accessStatus: "SUCCESS" },
    });
  }

  return { ok: true, recipeId };
}
