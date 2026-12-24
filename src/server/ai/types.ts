import { z } from "zod";

import { recipePatchSchema } from "@/server/import/conversation/schemas";
import { ingredientFormSchema, stepFormSchema } from "@/server/recipes/schema";

/**
 * Provider-agnostic AI extraction contract for conversation imports.
 *
 * The AI is a fallback: it only sees the conversation + local candidates, must return JSON, and
 * every response is validated with Zod before it can affect a candidate.
 */

export const aiRecipeSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).default(""),
  language: z.string().max(10).default("he"),
  ingredients: z.array(ingredientFormSchema).max(100).default([]),
  steps: z.array(stepFormSchema).max(100).default([]),
  sourceTurnIndex: z.number().int().default(-1),
  warnings: z.array(z.string()).default([]),
});

export type AIRecipe = z.infer<typeof aiRecipeSchema>;

export const aiProposalSchema = z.object({
  candidateTitle: z.string().min(1),
  title: z.string().min(1).max(200),
  summary: z.string().max(2000).default(""),
  sourceTurnIndices: z.array(z.number().int()).default([]),
  patches: z.array(recipePatchSchema).max(20).default([]),
});

export type AIProposal = z.infer<typeof aiProposalSchema>;

export const aiConversationResponseSchema = z.object({
  recipes: z.array(aiRecipeSchema).max(30).default([]),
  proposals: z.array(aiProposalSchema).max(60).default([]),
});

export type AIConversationResponse = z.infer<typeof aiConversationResponseSchema>;

export type AIUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
};

export type AIConversationResult = AIConversationResponse & {
  /** Provider-reported token usage, when the response includes it. */
  usage?: AIUsage;
};

export type AIConversationInput = {
  transcript: string;
  localCandidateTitles: string[];
  localCandidateSummaries: string;
  /** `proposals` when local recipes already exist and only changes need AI patches. */
  mode?: "proposals" | "full";
};

export interface ConversationAIExtractor {
  readonly provider: string;
  readonly model: string;
  extractConversation(input: AIConversationInput): Promise<AIConversationResult>;
}
