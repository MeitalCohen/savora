"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";

import { processConversationImport } from "./processor";
import {
  discardConversationCandidate,
  saveConversationCandidate,
  submitConversationImport,
  type DiscardCandidateResult,
  type SaveCandidateResult,
} from "./service";
import { chatGptShareConversationId } from "./share-link";

export type StartConversationImportResult =
  | { ok: true; importId: string }
  | { ok: false; message: string };

function scheduleProcessing(importId: string): void {
  after(async () => {
    try {
      await processConversationImport(importId);
    } catch (error) {
      console.error(`[conversation-import] ${importId} failed outside the processor`, error);
    }
  });
}

function isSingleHttpUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value);
}

async function startConversationImport(input: {
  inputKind: "PASTE" | "SHARE_LINK";
  useAi?: boolean;
  text?: string;
  sourceUrl?: string;
}): Promise<StartConversationImportResult> {
  const user = await requireUser();
  const result = await submitConversationImport({
    ownerId: user.id,
    inputKind: input.inputKind,
    useAi: input.useAi === true,
    text: input.text,
    sourceUrl: input.sourceUrl,
  });
  if (!result.ok) return result;

  scheduleProcessing(result.importId);
  revalidatePath("/import");
  return { ok: true, importId: result.importId };
}

/**
 * One input for both flows: a pasted conversation, or a ChatGPT share link. A single URL is
 * treated as a share link; anything else is treated as transcript text.
 */
export async function startConversationImportAction(input: {
  input: string;
  useAi?: boolean;
}): Promise<StartConversationImportResult> {
  const raw = typeof input?.input === "string" ? input.input.trim() : "";
  const useAi = input?.useAi === true;

  if (isSingleHttpUrl(raw)) {
    if (chatGptShareConversationId(raw) === null) {
      return { ok: false, message: he.import.conversation.shareInvalid };
    }
    return startConversationImport({ inputKind: "SHARE_LINK", useAi, sourceUrl: raw });
  }

  return startConversationImport({ inputKind: "PASTE", useAi, text: raw });
}

export async function startConversationPasteAction(input: {
  text: string;
  useAi?: boolean;
}): Promise<StartConversationImportResult> {
  return startConversationImport({
    inputKind: "PASTE",
    useAi: input?.useAi === true,
    text: typeof input?.text === "string" ? input.text : "",
  });
}

export async function startConversationShareAction(input: {
  url: string;
  useAi?: boolean;
}): Promise<StartConversationImportResult> {
  return startConversationImport({
    inputKind: "SHARE_LINK",
    useAi: input?.useAi === true,
    sourceUrl: typeof input?.url === "string" ? input.url : "",
  });
}

export async function saveConversationCandidateAction(input: {
  importId: string;
  candidateId: string;
  versionIndex?: number;
  acceptedProposalIds?: string[];
}): Promise<SaveCandidateResult> {
  const user = await requireUser();
  const result = await saveConversationCandidate({
    ownerId: user.id,
    importId: typeof input?.importId === "string" ? input.importId : "",
    candidateId: typeof input?.candidateId === "string" ? input.candidateId : "",
    versionIndex:
      typeof input?.versionIndex === "number" && Number.isInteger(input.versionIndex)
        ? input.versionIndex
        : undefined,
    acceptedProposalIds: Array.isArray(input?.acceptedProposalIds)
      ? input.acceptedProposalIds.filter((id): id is string => typeof id === "string")
      : [],
  });

  if (result.ok) {
    revalidatePath(`/import/conversation/${input.importId}`);
    revalidatePath("/import");
    revalidatePath("/");
    revalidatePath(`/recipes/${result.recipeId}`);
  }
  return result;
}

export async function discardConversationCandidateAction(input: {
  importId: string;
  candidateId: string;
}): Promise<DiscardCandidateResult> {
  const user = await requireUser();
  const result = await discardConversationCandidate({
    ownerId: user.id,
    importId: typeof input?.importId === "string" ? input.importId : "",
    candidateId: typeof input?.candidateId === "string" ? input.candidateId : "",
  });
  if (result.ok) {
    revalidatePath(`/import/conversation/${input.importId}`);
    revalidatePath("/import");
  }
  return result;
}
