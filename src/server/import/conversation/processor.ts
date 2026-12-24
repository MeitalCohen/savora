import { createHash, randomUUID } from "node:crypto";

import { prisma } from "@/server/db";
import { getConversationAIExtractor } from "@/server/ai/extractor";
import { recordAiUsage } from "@/server/ai/usage";
import type {
  AIConversationResponse,
  ConversationAIExtractor,
} from "@/server/ai/types";

import { ImportFailure, isBlockedFailure, isImportFailure } from "../errors";
import type { FetchLike } from "../fetcher";
import { buildConversationAIContext } from "./ai-context";
import { extractLocalConversation } from "./extract-local";
import { fetchChatGptShare } from "./share-link";
import {
  candidateVersionsSchema,
  changeProposalsSchema,
  conversationExtractionSchema,
  emptyRecipeValues,
  type CandidateVersion,
  type ConversationCandidateDraft,
  type ConversationExtraction,
  type RecipePatch,
} from "./schemas";
import { parsePastedTranscript, type ConversationTranscript } from "./transcript";

export type ConversationImportDeps = {
  fetchImpl?: FetchLike;
  /** Omit to use the configured provider; explicitly pass null to disable AI in tests. */
  aiExtractor?: ConversationAIExtractor | null;
  now?: () => Date;
  maxChars?: number;
  aiMaxInputChars?: number;
};

const DEFAULT_MAX_CHARS = 200_000;

function capped(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : text.slice(0, maxChars);
}

export function transcriptText(transcript: ConversationTranscript): string {
  return transcript.turns
    .map((turn) => `[${turn.index}] ${turn.role}: ${turn.text}`)
    .join("\n\n");
}

function candidateMatchesTitle(candidate: ConversationCandidateDraft, title: string): boolean {
  const normalized = title.trim().toLowerCase();
  if (normalized === "") return false;
  return [candidate.title, ...candidate.versions.map((version) => version.values.title)].some(
    (value) => {
      const candidateTitle = value.trim().toLowerCase();
      return candidateTitle === normalized || candidateTitle.includes(normalized) || normalized.includes(candidateTitle);
    },
  );
}

function proposalTurns(proposal: { sourceTurnIndices: number[] }): string {
  return [...proposal.sourceTurnIndices].sort((a, b) => a - b).join(",");
}

function turnExcerpts(transcript: ConversationTranscript, indices: number[]): { user: string; assistant: string } {
  const turns = transcript.turns.filter((turn) => indices.includes(turn.index));
  const user = turns.find((turn) => turn.role === "user")?.text ?? "";
  const assistant = turns.find((turn) => turn.role === "assistant")?.text ?? "";
  const clip = (text: string, max: number) => {
    const normalized = text.replace(/\s+/g, " ").trim();
    return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1)}…`;
  };
  return { user: clip(user, 500), assistant: clip(assistant, 1200) };
}

function aiVersion(recipe: AIConversationResponse["recipes"][number]): CandidateVersion {
  return {
    id: randomUUID(),
    values: emptyRecipeValues({
      title: recipe.title,
      description: recipe.description,
      language: recipe.language || "he",
      ingredients: recipe.ingredients,
      steps: recipe.steps,
      status: "NEEDS_REVIEW",
    }),
    warnings: recipe.warnings,
    sourceTurnIndex: recipe.sourceTurnIndex,
    origin: "ai",
    kind: "base",
    changeSummary: [],
    diff: null,
  };
}

function mergeAI(
  local: ConversationCandidateDraft[],
  ai: AIConversationResponse,
  transcript: ConversationTranscript,
): ConversationCandidateDraft[] {
  for (const recipe of ai.recipes) {
    if (local.some((candidate) => candidateMatchesTitle(candidate, recipe.title))) continue;
    const version = aiVersion(recipe);
    const validation = candidateVersionsSchema.safeParse([version]);
    if (!validation.success) continue;
    local.push({
      id: randomUUID(),
      title: recipe.title,
      versions: [version],
      proposals: [],
      warnings: [...new Set([...recipe.warnings, "ai_extracted"])],
    });
  }

  for (const proposal of ai.proposals) {
    let target =
      local.find((candidate) => candidateMatchesTitle(candidate, proposal.candidateTitle)) ?? null;
    if (!target) {
      const indices = new Set(proposal.sourceTurnIndices);
      target =
        local.find((candidate) =>
          candidate.proposals.some((existing) =>
            existing.sourceTurnIndices.some((index) => indices.has(index)),
          ),
        ) ?? null;
    }
    if (!target && local.length === 1) target = local[0] ?? null;
    if (!target) continue;

    const patches: RecipePatch[] = [...proposal.patches];
    if (patches.length === 0) continue;

    const excerpts = turnExcerpts(transcript, proposal.sourceTurnIndices);
    const existing = target.proposals.find(
      (candidateProposal) =>
        proposalTurns(candidateProposal) === proposalTurns(proposal) &&
        proposal.sourceTurnIndices.length > 0,
    );

    if (existing) {
      existing.title = proposal.title;
      existing.summary = proposal.summary;
      existing.patches = patches;
      existing.origin = "ai";
      existing.userRequestExcerpt = existing.userRequestExcerpt || excerpts.user;
      existing.assistantResponseExcerpt = existing.assistantResponseExcerpt || excerpts.assistant;
    } else {
      target.proposals.push({
        id: randomUUID(),
        title: proposal.title,
        summary: proposal.summary,
        sourceTurnIndices: [...proposal.sourceTurnIndices],
        userRequestExcerpt: excerpts.user,
        assistantResponseExcerpt: excerpts.assistant,
        origin: "ai",
        status: "PENDING",
        patches,
      });
    }
  }

  // Validate the whole shape before returning it; malformed AI output is ignored by the caller.
  return local;
}

type ClaimedRow = {
  id: string;
  ownerId: string;
  inputKind: "PASTE" | "SHARE_LINK";
  useAi: boolean;
  sourceUrl: string | null;
  rawTranscript: string | null;
};

async function processClaimed(
  row: ClaimedRow,
  deps: ConversationImportDeps,
): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const maxChars = deps.maxChars ?? positiveInt(process.env.CONVERSATION_MAX_CHARS, DEFAULT_MAX_CHARS);
  // The per-import checkbox is the final gate: unchecked means no AI call at all, even if a
  // provider is configured.
  const extractor = row.useAi
    ? deps.aiExtractor === undefined
      ? getConversationAIExtractor()
      : deps.aiExtractor
    : null;

  let stage: "READ_SOURCE" | "SEGMENT_RECIPES" | "EXTRACT_LOCAL" | "EXTRACT_AI" | "BUILD_CANDIDATES" | "DONE" =
    "READ_SOURCE";
  const advance = async (next: typeof stage): Promise<void> => {
    stage = next;
    await prisma.conversationImport
      .update({ where: { id: row.id }, data: { stage: next } })
      .catch(() => undefined);
  };

  try {
    let transcript: ConversationTranscript;
    if (row.inputKind === "SHARE_LINK") {
      if (!row.sourceUrl) throw new ImportFailure("CONVERSATION_UNAVAILABLE", "FETCH_SOURCE");
      transcript = await fetchChatGptShare(row.sourceUrl, { fetchImpl: deps.fetchImpl });
    } else {
      transcript = parsePastedTranscript(row.rawTranscript ?? "", "paste");
    }

    await advance("SEGMENT_RECIPES");
    await advance("EXTRACT_LOCAL");
    let local = extractLocalConversation(transcript);
    let aiMeta: ConversationExtraction["ai"] = null;

    const needsAI =
      extractor !== null &&
      (local.candidates.length === 0 ||
        local.candidates.some((candidate) =>
          candidate.proposals.some((proposal) => proposal.patches.length === 0),
        ));

    if (needsAI && extractor) {
      await advance("EXTRACT_AI");
      const aiStartedAt = Date.now();
      const aiKind = local.candidates.length > 0 ? "proposals" : "extraction";
      try {
        const aiContext = buildConversationAIContext({
          transcript,
          local,
          maxChars:
            deps.aiMaxInputChars ?? positiveInt(process.env.AI_MAX_INPUT_CHARS, 12_000),
        });
        const ai = await extractor.extractConversation(aiContext);
        await recordAiUsage({
          ownerId: row.ownerId,
          importId: row.id,
          kind: aiKind,
          provider: extractor.provider,
          model: extractor.model,
          status: "SUCCESS",
          tokens: ai.usage,
          durationMs: Date.now() - aiStartedAt,
        });
        local = { ...local, candidates: mergeAI(local.candidates, ai, transcript) };
        aiMeta = { used: true, provider: extractor.provider, model: extractor.model, error: null };
      } catch (error) {
        const message = error instanceof Error ? error.message : "AI extraction failed";
        await recordAiUsage({
          ownerId: row.ownerId,
          importId: row.id,
          kind: aiKind,
          provider: extractor.provider,
          model: extractor.model,
          status: "FAILED",
          durationMs: Date.now() - aiStartedAt,
        });
        aiMeta = { used: true, provider: extractor.provider, model: extractor.model, error: message };
        if (local.candidates.length === 0) {
          throw new ImportFailure("AI_EXTRACTION_FAILED", "EXTRACT");
        }
      }
    }

    await advance("BUILD_CANDIDATES");
    if (local.candidates.length === 0) {
      throw new ImportFailure("NO_CONVERSATION_RECIPE", "EXTRACT");
    }

    // Validate every candidate before persisting; a malformed candidate must fail loudly rather
    // than leak half-structured data into the review UI.
    for (const candidate of local.candidates) {
      candidateVersionsSchema.parse(candidate.versions);
      changeProposalsSchema.parse(candidate.proposals);
    }

    const extraction: ConversationExtraction = conversationExtractionSchema.parse({
      sourceKind: transcript.sourceKind,
      title: transcript.title,
      candidates: local.candidates,
      extras: local.extras.slice(0, 50),
      ai: aiMeta,
    });

    await prisma.$transaction(async (tx) => {
      await tx.conversationCandidate.deleteMany({ where: { importId: row.id } });
      for (let index = 0; index < extraction.candidates.length; index += 1) {
        const candidate = extraction.candidates[index];
        if (!candidate) continue;
        await tx.conversationCandidate.create({
          data: {
            importId: row.id,
            position: index,
            title: candidate.title,
            versionsJson: JSON.stringify(candidate.versions),
            proposalsJson: JSON.stringify(candidate.proposals),
            warningsJson: JSON.stringify(candidate.warnings),
          },
        });
      }
      await tx.conversationImport.update({
        where: { id: row.id },
        data: {
          status: "READY",
          stage: "DONE",
          completedAt: now(),
          errorCode: null,
          errorMessage: null,
          rawTranscript: capped(transcriptText(transcript), maxChars),
          transcriptHash: hashText(transcriptText(transcript)),
          extractionJson: JSON.stringify({
            sourceKind: extraction.sourceKind,
            title: extraction.title,
            extras: extraction.extras,
            ai: extraction.ai,
          }),
        },
      });
    });
  } catch (error) {
    const failure = isImportFailure(error)
      ? error
      : new ImportFailure("UNKNOWN", "EXTRACT");
    const code = failure.code;
    await prisma.conversationImport
      .update({
        where: { id: row.id },
        data: {
          status: isBlockedFailure(code) ? "BLOCKED" : "FAILED",
          stage,
          errorCode: code,
          errorMessage: failure.message,
          completedAt: now(),
        },
      })
      .catch(() => undefined);
  }
}

export async function processConversationImport(
  id: string,
  options: { allowStaleMs?: number } = {},
  deps: ConversationImportDeps = {},
): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const staleBefore = options.allowStaleMs
    ? new Date(now().getTime() - options.allowStaleMs)
    : null;

  const claimed = await prisma.conversationImport.updateMany({
    where: {
      id,
      OR: [
        { status: "QUEUED" },
        ...(staleBefore
          ? [{ status: "RUNNING" as const, updatedAt: { lt: staleBefore } }]
          : []),
      ],
    },
    data: { status: "RUNNING", stage: "READ_SOURCE", errorCode: null, errorMessage: null },
  });
  if (claimed.count === 0) return;

  const row = await prisma.conversationImport.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      inputKind: true,
      useAi: true,
      sourceUrl: true,
      rawTranscript: true,
    },
  });
  if (!row) return;

  await processClaimed(
    {
      id: row.id,
      ownerId: row.ownerId,
      inputKind: row.inputKind,
      useAi: row.useAi,
      sourceUrl: row.sourceUrl,
      rawTranscript: row.rawTranscript,
    },
    deps,
  );
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
