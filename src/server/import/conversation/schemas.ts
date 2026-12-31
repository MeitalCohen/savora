import { z } from "zod";

import {
  ingredientFormSchema,
  recipeFormSchema,
  stepFormSchema,
  type RecipeFormValues,
} from "@/server/recipes/schema";

/**
 * Conversation-import domain shapes. Everything persisted in ConversationCandidate JSON is
 * validated with these schemas when read back, following the project's extractionJson rule.
 */

export const versionDiffSchema = z.object({
  title: z.object({
    changed: z.boolean(),
    before: z.string(),
    after: z.string(),
  }),
  ingredients: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    changed: z.array(
      z.object({
        name: z.string(),
        fields: z.array(z.string()),
      }),
    ),
  }),
  steps: z.object({
    added: z.number().int(),
    removed: z.number().int(),
  }),
  metadata: z.array(z.string()),
});

export type VersionDiff = z.infer<typeof versionDiffSchema>;

export const candidateVersionSchema = z.object({
  id: z.string(),
  values: recipeFormSchema,
  warnings: z.array(z.string()).default([]),
  sourceTurnIndex: z.number().int().default(0),
  origin: z.enum(["local", "ai"]).default("local"),
  kind: z.enum(["base", "revision", "variant"]).default("base"),
  changeSummary: z.array(z.string()).default([]),
  diff: versionDiffSchema.nullable().default(null),
  appliedFromPartialChange: z.boolean().optional(),
});

export type CandidateVersion = z.infer<typeof candidateVersionSchema>;

export const recipePatchSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("addIngredient"),
    ingredient: ingredientFormSchema,
  }),
  z.object({
    op: z.literal("removeIngredient"),
    name: z.string().min(1),
  }),
  z.object({
    op: z.literal("replaceIngredient"),
    name: z.string().min(1),
    with: ingredientFormSchema,
  }),
  z.object({
    op: z.literal("addStep"),
    step: stepFormSchema,
    after: z.number().int().nonnegative().optional(),
  }),
  z.object({
    op: z.literal("replaceStep"),
    index: z.number().int().nonnegative(),
    step: stepFormSchema,
  }),
  z.object({
    op: z.literal("removeStep"),
    index: z.number().int().nonnegative(),
  }),
  z.object({
    op: z.literal("setNote"),
    note: z.string().min(1).max(4000),
  }),
  z.object({
    op: z.literal("setDescription"),
    description: z.string().max(2000),
  }),
  z.object({
    op: z.literal("setServings"),
    servings: z.string().max(30),
  }),
  z.object({
    op: z.literal("setTimes"),
    prepTime: z.string().optional(),
    cookTime: z.string().optional(),
    totalTime: z.string().optional(),
  }),
]);

export type RecipePatch = z.infer<typeof recipePatchSchema>;

export const changeProposalSchema = z.object({
  id: z.string(),
  title: z.string().min(1).max(200),
  summary: z.string().max(2000).default(""),
  sourceTurnIndices: z.array(z.number().int()).default([]),
  userRequestExcerpt: z.string().default(""),
  assistantResponseExcerpt: z.string().default(""),
  origin: z.enum(["local", "ai"]).default("local"),
  status: z.enum(["PENDING", "ACCEPTED", "IGNORED"]).default("PENDING"),
  patches: z.array(recipePatchSchema).default([]),
});

export type ChangeProposal = z.infer<typeof changeProposalSchema>;

export const conversationCandidateSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  versions: z.array(candidateVersionSchema).min(1),
  proposals: z.array(changeProposalSchema).default([]),
  warnings: z.array(z.string()).default([]),
});

export type ConversationCandidateDraft = z.infer<typeof conversationCandidateSchema>;

export const conversationExtractionSchema = z.object({
  sourceKind: z.enum(["paste", "share"]),
  title: z.string().nullable().optional(),
  candidates: z.array(conversationCandidateSchema).default([]),
  extras: z.array(z.string()).default([]),
  ai: z
    .object({
      used: z.boolean(),
      provider: z.string(),
      model: z.string().nullable(),
      error: z.string().nullable(),
    })
    .nullable()
    .optional(),
});

export type ConversationExtraction = z.infer<typeof conversationExtractionSchema>;

export const candidateVersionsSchema = z.array(candidateVersionSchema);
export const changeProposalsSchema = z.array(changeProposalSchema);
export const warningsSchema = z.array(z.string());

/** A complete candidate recipe with zeroed optional fields; callers fill title/ingredients/steps. */
export function emptyRecipeValues(overrides: Partial<RecipeFormValues> = {}): RecipeFormValues {
  return {
    title: "",
    description: "",
    status: "NEEDS_REVIEW",
    language: "he",
    prepTime: "",
    cookTime: "",
    totalTime: "",
    servings: "",
    difficulty: "",
    notes: "",
    sourceUrl: "",
    imageData: "",
    removeImage: false,
    categoryId: "",
    newCategoryName: "",
    ingredients: [],
    steps: [],
    ...overrides,
  };
}
