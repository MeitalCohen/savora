import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { runMaintenancePass } from "./service";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

function ago(ms: number): Date {
  return new Date(NOW.getTime() - ms);
}

async function resetDatabase(): Promise<void> {
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@example.com`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

async function createImportJob(
  ownerId: string,
  options: {
    status?: "QUEUED" | "RUNNING" | "FAILED";
    submittedUrl?: string;
    createdAt?: Date;
    updatedAt?: Date;
  } = {},
): Promise<string> {
  const job = await prisma.importJob.create({
    data: {
      ownerId,
      submittedUrl: options.submittedUrl ?? "not a valid url",
      inputChannel: "WEBSITE",
      status: options.status ?? "QUEUED",
      createdAt: options.createdAt ?? NOW,
      ...(options.updatedAt ? { updatedAt: options.updatedAt } : {}),
    },
    select: { id: true },
  });
  return job.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("runMaintenancePass", () => {
  it("recovers queued URL and conversation imports", async () => {
    const ownerId = await createUser("meital");
    const jobId = await createImportJob(ownerId);
    const conversation = await prisma.conversationImport.create({
      data: {
        ownerId,
        inputKind: "PASTE",
        useAi: false,
        status: "QUEUED",
        rawTranscript: "שלום, איך מכינים עוגה?",
        createdAt: NOW,
      },
      select: { id: true },
    });

    const result = await runMaintenancePass({ now: NOW });

    expect(result.importJobs).toEqual([jobId]);
    expect(result.conversationImports).toEqual([conversation.id]);

    const job = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("FAILED");
    expect(job.errorCode).toBe("INVALID_URL");

    const imported = await prisma.conversationImport.findUniqueOrThrow({
      where: { id: conversation.id },
    });
    expect(imported.status).toBe("FAILED");
    expect(imported.errorCode).toBe("NO_CONVERSATION_RECIPE");
  });

  it("reclaims stale RUNNING jobs but leaves fresh ones alone", async () => {
    const ownerId = await createUser("meital");
    const stale = await createImportJob(ownerId, {
      status: "RUNNING",
      createdAt: ago(20 * MINUTE_MS),
      updatedAt: ago(10 * MINUTE_MS),
    });
    const fresh = await createImportJob(ownerId, {
      status: "RUNNING",
      createdAt: ago(5 * MINUTE_MS),
      updatedAt: NOW,
    });

    const result = await runMaintenancePass({ now: NOW });

    expect(result.importJobs).toEqual([stale]);

    const staleRow = await prisma.importJob.findUniqueOrThrow({ where: { id: stale } });
    expect(staleRow.status).toBe("FAILED");
    const freshRow = await prisma.importJob.findUniqueOrThrow({ where: { id: fresh } });
    expect(freshRow.status).toBe("RUNNING");
  });

  it("bounds how many pending jobs a single pass processes", async () => {
    const ownerId = await createUser("meital");
    const first = await createImportJob(ownerId, { createdAt: ago(2 * MINUTE_MS) });
    await createImportJob(ownerId, { createdAt: ago(1 * MINUTE_MS) });

    const result = await runMaintenancePass({ now: NOW, limit: 1 });

    expect(result.importJobs).toEqual([first]);
    const remaining = await prisma.importJob.findMany();
    expect(remaining.map((row) => row.status).sort()).toEqual(["FAILED", "QUEUED"]);
  });

  it("enforces trash, conversation-history, and activity retention windows", async () => {
    const ownerId = await createUser("meital");

    const oldActivity = await prisma.activityLog.create({
      data: { userId: ownerId, action: "LOGIN", createdAt: ago(91 * DAY_MS) },
      select: { id: true },
    });
    const newActivity = await prisma.activityLog.create({
      data: { userId: ownerId, action: "LOGIN", createdAt: ago(DAY_MS) },
      select: { id: true },
    });

    const oldConversation = await prisma.conversationImport.create({
      data: {
        ownerId,
        inputKind: "PASTE",
        status: "FAILED",
        rawTranscript: "old",
        createdAt: ago(31 * DAY_MS),
      },
      select: { id: true },
    });
    const newConversation = await prisma.conversationImport.create({
      data: {
        ownerId,
        inputKind: "PASTE",
        status: "FAILED",
        rawTranscript: "new",
        createdAt: ago(DAY_MS),
      },
      select: { id: true },
    });

    const oldTrash = await prisma.recipe.create({
      data: { ownerId, title: "old", deletedAt: ago(8 * DAY_MS) },
      select: { id: true },
    });
    const newTrash = await prisma.recipe.create({
      data: { ownerId, title: "new", deletedAt: ago(DAY_MS) },
      select: { id: true },
    });

    const result = await runMaintenancePass({ now: NOW });

    expect(result.purged).toEqual({
      trash: 1,
      conversationImports: 1,
      activity: 1,
      passwordResetTokens: 0,
    });

    expect(await prisma.activityLog.findUnique({ where: { id: oldActivity.id } })).toBeNull();
    expect(await prisma.activityLog.findUnique({ where: { id: newActivity.id } })).not.toBeNull();
    expect(
      await prisma.conversationImport.findUnique({ where: { id: oldConversation.id } }),
    ).toBeNull();
    expect(
      await prisma.conversationImport.findUnique({ where: { id: newConversation.id } }),
    ).not.toBeNull();
    expect(await prisma.recipe.findUnique({ where: { id: oldTrash.id } })).toBeNull();
    expect(await prisma.recipe.findUnique({ where: { id: newTrash.id } })).not.toBeNull();
  });
});
