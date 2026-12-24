import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { IMPORT_HISTORY_DAYS, importHistoryStart, listImportHistory } from "./service";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_MS);
}

async function resetDatabase(): Promise<void> {
  await prisma.activityLog.deleteMany();
  // Cascades to recipes, import jobs, shopping lists, bot chats, and link codes.
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

async function createJob(ownerId: string, createdAt: Date, submittedUrl: string): Promise<void> {
  await prisma.importJob.create({
    data: {
      ownerId,
      submittedUrl,
      inputChannel: "TELEGRAM",
      createdAt,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

describe("importHistoryStart", () => {
  it("is a rolling 30-day window before now", () => {
    expect(IMPORT_HISTORY_DAYS).toBe(30);
    expect(importHistoryStart(NOW).toISOString()).toBe("2026-11-15T12:00:00.000Z");
  });
});

describe("listImportHistory", () => {
  it("shows only the owner's jobs from the last 30 days, newest first", async () => {
    const ownerId = await createUser("meital");
    const otherId = await createUser("other");

    await createJob(ownerId, daysAgo(1), "https://example.com/new");
    await createJob(ownerId, daysAgo(30), "https://example.com/boundary");
    await createJob(ownerId, daysAgo(31), "https://example.com/expired");
    await createJob(otherId, daysAgo(1), "https://example.com/other");

    const history = await listImportHistory(ownerId, { now: NOW });

    expect(history.total).toBe(2);
    expect(history.page).toBe(1);
    expect(history.pageSize).toBe(10);
    expect(history.pageCount).toBe(1);
    expect(history.items.map((job) => job.submittedUrl)).toEqual([
      "https://example.com/new",
      "https://example.com/boundary",
    ]);
  });

  it("paginates newest first and clamps a stale page to the last page", async () => {
    const ownerId = await createUser("meital");
    for (let index = 0; index < 12; index += 1) {
      await createJob(ownerId, daysAgo(index), `https://example.com/${index}`);
    }

    const first = await listImportHistory(ownerId, { now: NOW, pageSize: 5 });
    expect(first.total).toBe(12);
    expect(first.pageCount).toBe(3);
    expect(first.items.map((job) => job.submittedUrl)).toEqual([
      "https://example.com/0",
      "https://example.com/1",
      "https://example.com/2",
      "https://example.com/3",
      "https://example.com/4",
    ]);

    const second = await listImportHistory(ownerId, { now: NOW, pageSize: 5, page: 2 });
    expect(second.items.map((job) => job.submittedUrl)).toEqual([
      "https://example.com/5",
      "https://example.com/6",
      "https://example.com/7",
      "https://example.com/8",
      "https://example.com/9",
    ]);

    const last = await listImportHistory(ownerId, { now: NOW, pageSize: 5, page: 3 });
    expect(last.items.map((job) => job.submittedUrl)).toEqual([
      "https://example.com/10",
      "https://example.com/11",
    ]);

    const stale = await listImportHistory(ownerId, { now: NOW, pageSize: 5, page: 99 });
    expect(stale.page).toBe(3);
    expect(stale.items).toHaveLength(2);

    const belowFirst = await listImportHistory(ownerId, { now: NOW, pageSize: 5, page: 0 });
    expect(belowFirst.page).toBe(1);
  });

  it("returns an empty first page when there is no history", async () => {
    const ownerId = await createUser("meital");

    const history = await listImportHistory(ownerId, { now: NOW });

    expect(history).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
      pageCount: 1,
    });
  });
});
