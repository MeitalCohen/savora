import { beforeEach, describe, expect, it } from "vitest";

import type { AIConversationInput, ConversationAIExtractor } from "@/server/ai/types";
import { prisma } from "@/server/db";

import { processConversationImport } from "./processor";
import {
  discardConversationCandidate,
  getConversationImport,
  saveConversationCandidate,
  submitConversationImport,
} from "./service";
import { SAMPLE_TURNS } from "./test-fixtures";

const SAMPLE_TEXT = SAMPLE_TURNS.map((turn) =>
  `${turn.role === "user" ? "You said:" : "ChatGPT said:"}\n${turn.text}`,
).join("\n\n");

async function resetDatabase(): Promise<void> {
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("conversation import processing", () => {
  it("extracts candidates and saves a chosen version with AI_CHAT provenance", async () => {
    const ownerId = await createUser("meital");
    const submitted = await submitConversationImport({
      ownerId,
      inputKind: "PASTE",
      text: SAMPLE_TEXT,
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;

    await processConversationImport(submitted.importId, {}, { aiExtractor: null });

    const dto = await getConversationImport(ownerId, submitted.importId);
    expect(dto?.status).toBe("READY");
    expect(dto?.candidates).toHaveLength(2);
    expect(dto?.candidates[0]?.proposals).toHaveLength(3);
    expect(dto?.candidates[1]?.versions).toHaveLength(2);

    const rawBefore = await prisma.conversationImport.findUniqueOrThrow({
      where: { id: submitted.importId },
      select: { rawTranscript: true },
    });
    expect(rawBefore.rawTranscript).not.toBeNull();

    const beans = dto?.candidates[0];
    expect(beans).toBeDefined();
    if (!beans) return;

    const saved = await saveConversationCandidate({
      ownerId,
      importId: submitted.importId,
      candidateId: beans.id,
      versionIndex: 0,
      acceptedProposalIds: [beans.proposals[0]?.id ?? ""],
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: saved.recipeId },
      include: { ingredients: true, steps: true, sources: true },
    });
    expect(recipe.status).toBe("NEEDS_REVIEW");
    expect(recipe.title).toBe("שעועית ירוקה מוקפצת עם שום ולימון");
    expect(recipe.ingredients).toHaveLength(5);
    expect(recipe.steps).toHaveLength(6);
    expect(recipe.sources[0]?.sourceType).toBe("AI_CHAT");
    expect(recipe.sources[0]?.platform).toBe("ai-chat");
    expect(recipe.notes).toContain("שינוי אפשרי מהשיחה");

    const rawAfter = await prisma.conversationImport.findUniqueOrThrow({
      where: { id: submitted.importId },
      select: { rawTranscript: true },
    });
    expect(rawAfter.rawTranscript).toBeNull();

    const again = await saveConversationCandidate({
      ownerId,
      importId: submitted.importId,
      candidateId: beans.id,
      versionIndex: 0,
    });
    expect(again).toEqual({ ok: true, recipeId: saved.recipeId });
    expect(await prisma.recipe.count()).toBe(1);

    const sauce = dto?.candidates[1];
    expect(sauce).toBeDefined();
    if (!sauce) return;
    const savedSauce = await saveConversationCandidate({
      ownerId,
      importId: submitted.importId,
      candidateId: sauce.id,
      versionIndex: 1,
    });
    expect(savedSauce.ok).toBe(true);
    if (!savedSauce.ok) return;
    const soyRecipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: savedSauce.recipeId },
      select: { title: true, status: true },
    });
    expect(soyRecipe.title).toBe("רוטב סויה, שום ודבש");
    expect(soyRecipe.status).toBe("NEEDS_REVIEW");
  });

  it("discards a candidate without creating a recipe and clears the raw transcript", async () => {
    const ownerId = await createUser("meital");
    const submitted = await submitConversationImport({
      ownerId,
      inputKind: "PASTE",
      text: SAMPLE_TEXT,
    });
    if (!submitted.ok) throw new Error("submit failed");
    await processConversationImport(submitted.importId, {}, { aiExtractor: null });
    const dto = await getConversationImport(ownerId, submitted.importId);
    const candidate = dto?.candidates[0];
    if (!candidate) throw new Error("candidate missing");

    const discarded = await discardConversationCandidate({
      ownerId,
      importId: submitted.importId,
      candidateId: candidate.id,
    });
    expect(discarded).toEqual({ ok: true });
    expect(await prisma.recipe.count()).toBe(0);
    const row = await prisma.conversationImport.findUniqueOrThrow({
      where: { id: submitted.importId },
      select: { rawTranscript: true },
    });
    expect(row.rawTranscript).toBeNull();
  });

  it("merges AI patch proposals into local candidates and applies accepted patches on save", async () => {
    const ownerId = await createUser("meital");
    let calls = 0;
    let capturedInput: AIConversationInput | null = null;
    const fakeAI: ConversationAIExtractor = {
      provider: "deepseek",
      model: "deepseek-chat",
      async extractConversation(input) {
        calls += 1;
        capturedInput = input;
        return {
          recipes: [],
          proposals: [
            {
              candidateTitle: "שעועית ירוקה מוקפצת עם שום ולימון",
              title: "הוספת שלב קליית שומשום",
              summary: "נוסף שלב אחד",
              sourceTurnIndices: [8, 9],
              patches: [
                {
                  op: "addStep",
                  step: {
                    text: "קולים את השומשום במחבת יבשה.",
                    durationMinutes: "",
                    temperatureValue: "",
                    temperatureUnit: "",
                    notes: "",
                  },
                },
              ],
            },
          ],
          usage: {
            inputTokens: 1000,
            outputTokens: 250,
            totalTokens: 1250,
            cacheHitTokens: 200,
            cacheMissTokens: 800,
          },
        };
      },
    };

    const submitted = await submitConversationImport({
      ownerId,
      inputKind: "PASTE",
      useAi: true,
      text: SAMPLE_TEXT,
    });
    if (!submitted.ok) throw new Error("submit failed");
    await processConversationImport(submitted.importId, {}, { aiExtractor: fakeAI });
    expect(calls).toBe(1);
    const captured = capturedInput as AIConversationInput | null;
    expect(captured?.transcript).toContain("Existing recipe candidate:");
    expect(captured?.transcript).not.toContain("רוטב שום, לימון וחרדל");
    expect(captured?.transcript).not.toContain("רוטב סויה, שום ודבש");
    expect(captured?.transcript.length ?? Number.POSITIVE_INFINITY).toBeLessThan(SAMPLE_TEXT.length);

    const usageEvent = await prisma.aiUsageEvent.findFirstOrThrow();
    expect(usageEvent).toMatchObject({
      kind: "proposals",
      provider: "deepseek",
      model: "deepseek-chat",
      status: "SUCCESS",
      inputTokens: 1000,
      outputTokens: 250,
      totalTokens: 1250,
      cacheHitTokens: 200,
      cacheMissTokens: 800,
    });
    expect(usageEvent.estimatedCostUsd).not.toBeNull();

    const dto = await getConversationImport(ownerId, submitted.importId);
    const beans = dto?.candidates[0];
    if (!beans) throw new Error("candidate missing");
    const aiProposal = beans.proposals.find((proposal) => proposal.origin === "ai");
    expect(aiProposal?.patches).toHaveLength(1);

    const saved = await saveConversationCandidate({
      ownerId,
      importId: submitted.importId,
      candidateId: beans.id,
      versionIndex: 0,
      acceptedProposalIds: aiProposal ? [aiProposal.id] : [],
    });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: saved.recipeId },
      include: { steps: true },
    });
    expect(recipe.steps).toHaveLength(7);
    expect(recipe.steps.some((step) => step.text.includes("קולים את השומשום"))).toBe(true);
  });

  it("does not call AI or record usage when the per-import checkbox is unchecked", async () => {
    const ownerId = await createUser("meital");
    let calls = 0;
    const fakeAI: ConversationAIExtractor = {
      provider: "deepseek",
      model: "deepseek-flash",
      async extractConversation() {
        calls += 1;
        return { recipes: [], proposals: [] };
      },
    };
    const submitted = await submitConversationImport({
      ownerId,
      inputKind: "PASTE",
      text: SAMPLE_TEXT,
    });
    if (!submitted.ok) throw new Error("submit failed");
    const before = await getConversationImport(ownerId, submitted.importId);
    expect(before?.useAi).toBe(false);

    await processConversationImport(submitted.importId, {}, { aiExtractor: fakeAI });

    expect(calls).toBe(0);
    const dto = await getConversationImport(ownerId, submitted.importId);
    expect(dto?.status).toBe("READY");
    expect(dto?.candidates).toHaveLength(2);
    expect(await prisma.aiUsageEvent.count()).toBe(0);
  });

  it("fails cleanly when no recipe and no AI result exist", async () => {
    const ownerId = await createUser("meital");
    const submitted = await submitConversationImport({
      ownerId,
      inputKind: "PASTE",
      text: "שלום, בואו נדבר על משהו אחר לגמרי בלי שום מתכון.",
    });
    if (!submitted.ok) throw new Error("submit failed");
    await processConversationImport(submitted.importId, {}, { aiExtractor: null });
    const dto = await getConversationImport(ownerId, submitted.importId);
    expect(dto?.status).toBe("FAILED");
    expect(dto?.errorCode).toBe("NO_CONVERSATION_RECIPE");
  });

  it("keeps sessions owner-scoped", async () => {
    const ownerId = await createUser("owner");
    const otherId = await createUser("other");
    const submitted = await submitConversationImport({
      ownerId,
      inputKind: "PASTE",
      text: SAMPLE_TEXT,
    });
    if (!submitted.ok) throw new Error("submit failed");
    await processConversationImport(submitted.importId, {}, { aiExtractor: null });

    expect(await getConversationImport(otherId, submitted.importId)).toBeNull();
    const dto = await getConversationImport(ownerId, submitted.importId);
    const candidate = dto?.candidates[0];
    if (!candidate) throw new Error("candidate missing");
    const result = await saveConversationCandidate({
      ownerId: otherId,
      importId: submitted.importId,
      candidateId: candidate.id,
    });
    expect(result).toMatchObject({ ok: false });
  });
});
