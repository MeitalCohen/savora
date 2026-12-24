import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  estimateUsageCostUsd,
  getAiUsageDashboard,
  isDeepSeekPeakTime,
  recordAiUsage,
} from "./usage";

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

describe("estimateUsageCostUsd", () => {
  const offPeak = new Date("2026-12-23T12:00:00.000Z"); // Wednesday, outside peak windows
  const peak = new Date("2026-12-23T02:00:00.000Z"); // Wednesday, 01:00–04:00 UTC peak
  const weekend = new Date("2026-12-26T02:00:00.000Z"); // Saturday, off-peak

  it("prices cache-hit, cache-miss and output tokens per million", () => {
    const cost = estimateUsageCostUsd(
      "deepseek-flash",
      { inputTokens: 1000, cacheHitTokens: 200, cacheMissTokens: 800, outputTokens: 500 },
      offPeak,
    );
    expect(cost).toBeCloseTo((200 * 0.003 + 800 * 0.15 + 500 * 0.6) / 1_000_000, 12);
  });

  it("doubles the estimate during peak windows and is off-peak on weekends", () => {
    const tokens = { inputTokens: 1000, cacheMissTokens: 1000, outputTokens: 500 };
    const offPeakCost = estimateUsageCostUsd("deepseek-flash", tokens, offPeak) ?? 0;
    const peakCost = estimateUsageCostUsd("deepseek-flash", tokens, peak) ?? 0;
    const weekendCost = estimateUsageCostUsd("deepseek-flash", tokens, weekend) ?? 0;

    expect(peakCost).toBeCloseTo(offPeakCost * 2, 12);
    expect(weekendCost).toBeCloseTo(offPeakCost, 12);
    expect(isDeepSeekPeakTime(peak)).toBe(true);
    expect(isDeepSeekPeakTime(weekend)).toBe(false);
  });

  it("returns null when no token counts are available", () => {
    expect(estimateUsageCostUsd("deepseek-flash", {}, offPeak)).toBeNull();
  });

  it("uses different defaults for a pro model", () => {
    const flash = estimateUsageCostUsd("deepseek-flash", { inputTokens: 1000 }, offPeak) ?? 0;
    const pro = estimateUsageCostUsd("deepseek-v4-pro", { inputTokens: 1000 }, offPeak) ?? 0;
    expect(pro).toBeGreaterThan(flash);
  });
});

describe("AI usage recording and dashboard", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("records calls and aggregates totals, days, and recent events", async () => {
    const ownerId = await createUser("meital");
    const now = new Date("2026-12-23T12:00:00.000Z");

    await recordAiUsage({
      ownerId,
      kind: "proposals",
      provider: "deepseek",
      model: "deepseek-flash",
      status: "SUCCESS",
      tokens: { inputTokens: 1000, outputTokens: 500, totalTokens: 1500, cacheHitTokens: 400 },
      durationMs: 1200,
      createdAt: now,
    });
    await recordAiUsage({
      ownerId,
      kind: "extraction",
      provider: "deepseek",
      model: "deepseek-flash",
      status: "FAILED",
      durationMs: 300,
      createdAt: now,
    });

    const dashboard = await getAiUsageDashboard({ now, days: 30, recentLimit: 10 });

    expect(dashboard.totals.calls).toBe(2);
    expect(dashboard.totals.failedCalls).toBe(1);
    expect(dashboard.totals.inputTokens).toBe(1000);
    expect(dashboard.totals.outputTokens).toBe(500);
    expect(dashboard.totals.totalTokens).toBe(1500);
    expect(dashboard.totals.cacheHitTokens).toBe(400);
    expect(dashboard.totals.estimatedCostUsd).toBeGreaterThan(0);
    expect(dashboard.days[0]).toMatchObject({ date: "2026-12-23", calls: 2 });
    expect(dashboard.recent).toHaveLength(2);
    expect(dashboard.recent[0]?.owner.username).toBe("meital");
  });

  it("does not record a cost for failed calls", async () => {
    const ownerId = await createUser("meital");
    await recordAiUsage({
      ownerId,
      kind: "extraction",
      provider: "deepseek",
      model: "deepseek-flash",
      status: "FAILED",
      tokens: { inputTokens: 1000, outputTokens: 100 },
    });
    const event = await prisma.aiUsageEvent.findFirstOrThrow();
    expect(event.estimatedCostUsd).toBeNull();
    expect(event.totalTokens).toBe(1100);
  });
});
