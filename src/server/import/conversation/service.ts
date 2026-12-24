import { he } from "@/lib/i18n/he";
import { prisma } from "@/server/db";
import { logActivity } from "@/server/activity/service";
import { createRecipe, platformFromUrl } from "@/server/recipes/service";
import type { RecipeFormValues } from "@/server/recipes/schema";

import { IMPORT_ERROR_MESSAGES } from "../errors";
import { validateImportUrl } from "../url-guard";
import { applyPatches } from "./diff";
import {
  candidateVersionsSchema,
  changeProposalsSchema,
  warningsSchema,
  type CandidateVersion,
  type ChangeProposal,
} from "./schemas";
import { chatGptShareConversationId } from "./share-link";

import type {
  ConversationCandidateStatus,
  ConversationImportStage,
  ConversationImportStatus,
  ConversationInputKind,
} from "@/generated/prisma/enums";

export type ConversationCandidateDto = {
  id: string;
  position: number;
  title: string;
  status: ConversationCandidateStatus;
  recipeId: string | null;
  selectedVersion: number | null;
  versions: CandidateVersion[];
  proposals: ChangeProposal[];
  warnings: string[];
};

export type ConversationImportDto = {
  id: string;
  inputKind: ConversationInputKind;
  useAi: boolean;
  sourceUrl: string | null;
  status: ConversationImportStatus;
  stage: ConversationImportStage;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  candidates: ConversationCandidateDto[];
  savedCount: number;
  pendingCount: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 30;
const DEFAULT_MAX_CHARS = 200_000;

function maxChars(): number {
  const configured = Number(process.env.CONVERSATION_MAX_CHARS);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_MAX_CHARS;
}

function parseArray<T>(raw: string | null, parse: (value: unknown) => T, fallback: T): T {
  if (!raw) return fallback;
  try {
    return parse(JSON.parse(raw) as unknown);
  } catch {
    return fallback;
  }
}

function parseVersions(raw: string): CandidateVersion[] {
  const parsed = parseArray(raw, (value) => candidateVersionsSchema.parse(value), []);
  return parsed;
}

function parseProposals(raw: string | null): ChangeProposal[] {
  return parseArray(raw, (value) => changeProposalsSchema.parse(value), []);
}

function parseWarnings(raw: string | null): string[] {
  return parseArray(raw, (value) => warningsSchema.parse(value), []);
}

type CandidateRow = {
  id: string;
  position: number;
  title: string;
  status: ConversationCandidateStatus;
  recipeId: string | null;
  selectedVersion: number | null;
  versionsJson: string;
  proposalsJson: string | null;
  warningsJson: string | null;
};

type ImportRow = {
  id: string;
  inputKind: ConversationInputKind;
  useAi: boolean;
  sourceUrl: string | null;
  status: ConversationImportStatus;
  stage: ConversationImportStage;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  candidates: CandidateRow[];
};

function toCandidateDto(row: CandidateRow): ConversationCandidateDto {
  return {
    id: row.id,
    position: row.position,
    title: row.title,
    status: row.status,
    recipeId: row.recipeId,
    selectedVersion: row.selectedVersion,
    versions: parseVersions(row.versionsJson),
    proposals: parseProposals(row.proposalsJson),
    warnings: parseWarnings(row.warningsJson),
  };
}

function toImportDto(row: ImportRow): ConversationImportDto {
  const candidates = row.candidates
    .slice()
    .sort((a, b) => a.position - b.position)
    .map(toCandidateDto);
  return {
    id: row.id,
    inputKind: row.inputKind,
    useAi: row.useAi,
    sourceUrl: row.sourceUrl,
    status: row.status,
    stage: row.stage,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    candidates,
    savedCount: candidates.filter((candidate) => candidate.status === "SAVED").length,
    pendingCount: candidates.filter((candidate) => candidate.status === "PENDING").length,
  };
}

const importInclude = {
  candidates: { orderBy: { position: "asc" as const } },
} as const;

export type SubmitConversationResult =
  | { ok: true; importId: string }
  | { ok: false; message: string };

export async function submitConversationImport(input: {
  ownerId: string;
  inputKind: ConversationInputKind;
  useAi?: boolean;
  text?: string;
  sourceUrl?: string;
}): Promise<SubmitConversationResult> {
  const owner = await prisma.user.findUnique({
    where: { id: input.ownerId },
    select: { disabledAt: true },
  });
  if (!owner) return { ok: false, message: IMPORT_ERROR_MESSAGES.UNKNOWN };
  if (owner.disabledAt !== null) {
    return { ok: false, message: IMPORT_ERROR_MESSAGES.ACCOUNT_DISABLED };
  }

  const limit = maxChars();

  if (input.inputKind === "PASTE") {
    const text = (input.text ?? "").trim();
    if (text.length < 20) return { ok: false, message: he.import.pasteTooShort };
    if (text.length > limit) return { ok: false, message: he.import.pasteTooLong };

    const row = await prisma.conversationImport.create({
      data: {
        ownerId: input.ownerId,
        inputKind: "PASTE",
        useAi: input.useAi === true,
        status: "QUEUED",
        stage: "READ_SOURCE",
        rawTranscript: text,
      },
      select: { id: true },
    });
    await logActivity({
      userId: input.ownerId,
      action: "IMPORT_SUBMITTED",
      targetType: "conversationImport",
      targetId: row.id,
      targetLabel: "AI conversation",
      metadata: {
        channel: "WEBSITE",
        kind: "AI_CHAT",
        inputKind: "PASTE",
        useAi: input.useAi === true,
      },
    });
    return { ok: true, importId: row.id };
  }

  const sourceUrl = (input.sourceUrl ?? "").trim();
  if (chatGptShareConversationId(sourceUrl) === null) {
    return { ok: false, message: he.import.conversation.shareInvalid };
  }
  const validated = validateImportUrl(sourceUrl);
  if (!validated.ok) {
    return { ok: false, message: IMPORT_ERROR_MESSAGES[validated.code] };
  }

  const row = await prisma.conversationImport.create({
    data: {
      ownerId: input.ownerId,
      inputKind: "SHARE_LINK",
      useAi: input.useAi === true,
      sourceUrl: validated.url.toString(),
      status: "QUEUED",
      stage: "READ_SOURCE",
    },
    select: { id: true },
  });
  await logActivity({
    userId: input.ownerId,
    action: "IMPORT_SUBMITTED",
    targetType: "conversationImport",
    targetId: row.id,
    targetLabel: validated.url.toString(),
    metadata: {
      channel: "WEBSITE",
      kind: "AI_CHAT",
      inputKind: "SHARE_LINK",
      useAi: input.useAi === true,
    },
  });
  return { ok: true, importId: row.id };
}

export async function getConversationImport(
  ownerId: string,
  id: string,
): Promise<ConversationImportDto | null> {
  const row = await prisma.conversationImport.findFirst({
    where: { id, ownerId },
    include: importInclude,
  });
  return row ? toImportDto(row) : null;
}

export async function listConversationImports(
  ownerId: string,
  options: { limit?: number; now?: Date } = {},
): Promise<ConversationImportDto[]> {
  const now = options.now ?? new Date();
  const rows = await prisma.conversationImport.findMany({
    where: {
      ownerId,
      createdAt: { gte: new Date(now.getTime() - HISTORY_DAYS * DAY_MS) },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(options.limit ?? 20, 1), 50),
    include: importInclude,
  });
  return rows.map(toImportDto);
}

export type SaveCandidateResult =
  | { ok: true; recipeId: string }
  | { ok: false; message: string };

export async function saveConversationCandidate(input: {
  ownerId: string;
  importId: string;
  candidateId: string;
  versionIndex?: number;
  acceptedProposalIds?: string[];
}): Promise<SaveCandidateResult> {
  const owner = await prisma.user.findUnique({
    where: { id: input.ownerId },
    select: { disabledAt: true },
  });
  if (!owner) return { ok: false, message: IMPORT_ERROR_MESSAGES.UNKNOWN };
  if (owner.disabledAt !== null) {
    return { ok: false, message: IMPORT_ERROR_MESSAGES.ACCOUNT_DISABLED };
  }

  const row = await prisma.conversationImport.findFirst({
    where: { id: input.importId, ownerId: input.ownerId },
    include: importInclude,
  });
  if (!row) return { ok: false, message: he.import.conversation.notFound };

  const candidateRow = row.candidates.find((candidate) => candidate.id === input.candidateId);
  if (!candidateRow) return { ok: false, message: he.import.conversation.candidateNotFound };
  if (candidateRow.status === "DISCARDED") {
    return { ok: false, message: he.import.conversation.candidateAlreadyDiscarded };
  }
  if (candidateRow.status === "SAVED" && candidateRow.recipeId) {
    return { ok: true, recipeId: candidateRow.recipeId };
  }

  const versions = parseVersions(candidateRow.versionsJson);
  if (versions.length === 0) {
    return { ok: false, message: he.import.conversation.saveFailed };
  }
  const versionIndex =
    input.versionIndex !== undefined && input.versionIndex >= 0 && input.versionIndex < versions.length
      ? input.versionIndex
      : versions.length - 1;
  const version = versions[versionIndex];
  if (!version) return { ok: false, message: he.import.conversation.saveFailed };

  const proposals = parseProposals(candidateRow.proposalsJson);
  const accepted = new Set(input.acceptedProposalIds ?? []);
  const appliedPatchProposals = proposals.map((proposal) => {
    const isAccepted = accepted.has(proposal.id);
    return {
      ...proposal,
      status: isAccepted ? ("ACCEPTED" as const) : ("IGNORED" as const),
    };
  });

  let values: RecipeFormValues = { ...version.values, status: "NEEDS_REVIEW", sourceUrl: "" };
  for (const proposal of appliedPatchProposals) {
    if (proposal.status !== "ACCEPTED") continue;
    if (proposal.patches.length > 0) {
      values = applyPatches(values, proposal.patches);
    } else {
      // Local-only proposal: accepting it turns it into an explicit recipe note instead of
      // inventing structured edits.
      const note = `שינוי אפשרי מהשיחה: ${proposal.title}\n${proposal.assistantResponseExcerpt}`.slice(0, 2000);
      values = applyPatches(values, [{ op: "setNote", note }]);
    }
  }

  let recipeId: string;
  try {
    recipeId = await createRecipe(input.ownerId, values);
  } catch {
    return { ok: false, message: he.import.conversation.saveFailed };
  }

  const platform = row.sourceUrl ? platformFromUrl(row.sourceUrl) : "ai-chat";
  const extractionJson = JSON.stringify({
    method: "AI_CHAT",
    importId: row.id,
    candidateId: candidateRow.id,
    versionIndex,
    origin: version.origin,
    kind: version.kind,
    changeSummary: version.changeSummary,
    transcriptHash: row.transcriptHash,
  });

  await prisma.$transaction([
    prisma.recipeSource.create({
      data: {
        recipeId,
        platform,
        sourceUrl: row.sourceUrl ?? "",
        sourceType: "AI_CHAT",
        accessStatus: "SUCCESS",
        sourceTitle: values.title,
        contentFingerprint: row.transcriptHash,
      },
    }),
    prisma.recipe.update({
      where: { id: recipeId },
      data: { extractionJson },
    }),
    prisma.conversationCandidate.update({
      where: { id: candidateRow.id },
      data: {
        status: "SAVED",
        recipeId,
        selectedVersion: versionIndex,
        proposalsJson: JSON.stringify(appliedPatchProposals),
      },
    }),
    // The raw conversation is no longer needed after the user acts on a candidate.
    prisma.conversationImport.update({
      where: { id: row.id },
      data: { rawTranscript: null },
    }),
  ]);

  await logActivity({
    userId: input.ownerId,
    action: "RECIPE_CREATED",
    targetType: "recipe",
    targetId: recipeId,
    targetLabel: values.title,
    metadata: {
      method: "AI_CHAT",
      importId: row.id,
      candidateId: candidateRow.id,
      versionIndex,
    },
  });

  return { ok: true, recipeId };
}

export type DiscardCandidateResult = { ok: true } | { ok: false; message: string };

export async function discardConversationCandidate(input: {
  ownerId: string;
  importId: string;
  candidateId: string;
}): Promise<DiscardCandidateResult> {
  const row = await prisma.conversationImport.findFirst({
    where: { id: input.importId, ownerId: input.ownerId },
    select: { id: true, candidates: { select: { id: true, status: true } } },
  });
  if (!row) return { ok: false, message: he.import.conversation.notFound };
  const candidate = row.candidates.find((item) => item.id === input.candidateId);
  if (!candidate) return { ok: false, message: he.import.conversation.candidateNotFound };
  if (candidate.status === "SAVED") {
    return { ok: false, message: he.import.conversation.candidateAlreadySaved };
  }
  if (candidate.status === "DISCARDED") return { ok: true };

  await prisma.conversationCandidate.update({
    where: { id: candidate.id },
    data: { status: "DISCARDED" },
  });
  // The raw conversation is no longer needed after the user acts on a candidate.
  await prisma.conversationImport.update({
    where: { id: row.id },
    data: { rawTranscript: null },
  });
  return { ok: true };
}

export async function findNextPendingConversationImport(
  staleBefore: Date,
): Promise<{ id: string } | null> {
  return prisma.conversationImport.findFirst({
    where: {
      OR: [{ status: "QUEUED" }, { status: "RUNNING", updatedAt: { lt: staleBefore } }],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
}

export async function purgeExpiredConversationImports(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - HISTORY_DAYS * DAY_MS);
  const result = await prisma.conversationImport.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return result.count;
}
