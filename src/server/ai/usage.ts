import { toDateInputValue, startOfZonedDay } from "@/lib/dates";
import { prisma } from "@/server/db";

/**
 * AI usage tracking and dashboard data.
 *
 * Token counts are whatever the provider reported in its `usage` payload. Cost is an estimate:
 * rates default to DeepSeek's published off-peak list prices and are doubled during the
 * documented peak windows (UTC Mon–Fri 01:00–04:00 and 06:00–10:00). All rates can be overridden
 * with env vars; this is not an official invoice.
 */

const PER_MILLION = 1_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

type ModelRates = { cacheHit: number; cacheMiss: number; output: number };

// Current published off-peak list prices (USD per 1M tokens). Override via env if they change.
const FLASH_RATES: ModelRates = { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 };
const PRO_RATES: ModelRates = { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 };

function envRate(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function ratesForModel(model: string): ModelRates {
  const defaults = /pro/i.test(model) ? PRO_RATES : FLASH_RATES;
  return {
    cacheHit: envRate("DEEPSEEK_PRICE_CACHE_HIT_PER_MTOK", defaults.cacheHit),
    cacheMiss: envRate("DEEPSEEK_PRICE_CACHE_MISS_PER_MTOK", defaults.cacheMiss),
    output: envRate("DEEPSEEK_PRICE_OUTPUT_PER_MTOK", defaults.output),
  };
}

function peakMultiplier(): number {
  const configured = Number(process.env.DEEPSEEK_PEAK_MULTIPLIER);
  return Number.isFinite(configured) && configured >= 1 ? configured : 2;
}

export function isDeepSeekPeakTime(date: Date): boolean {
  const day = date.getUTCDay();
  if (day === 0 || day === 6) return false;
  const hour = date.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

export type UsageTokens = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
};

/** Estimated USD cost; `null` when no token counts are available. */
export function estimateUsageCostUsd(
  model: string,
  tokens: UsageTokens,
  at: Date = new Date(),
): number | null {
  const hasAny =
    tokens.inputTokens !== undefined ||
    tokens.outputTokens !== undefined ||
    tokens.totalTokens !== undefined ||
    tokens.cacheHitTokens !== undefined ||
    tokens.cacheMissTokens !== undefined;
  if (!hasAny) return null;

  const input = tokens.inputTokens ?? 0;
  const cacheHit = tokens.cacheHitTokens ?? 0;
  const cacheMiss =
    tokens.cacheMissTokens ?? Math.max(0, input - cacheHit);
  const output =
    tokens.outputTokens ??
    Math.max(0, (tokens.totalTokens ?? input) - input);

  const rates = ratesForModel(model);
  const multiplier = isDeepSeekPeakTime(at) ? peakMultiplier() : 1;
  const cost =
    (cacheHit * rates.cacheHit + cacheMiss * rates.cacheMiss + output * rates.output) /
    PER_MILLION;

  return cost * multiplier;
}

export type RecordAiUsageInput = {
  ownerId: string;
  importId?: string | null;
  kind: string;
  provider: string;
  model: string;
  status: "SUCCESS" | "FAILED";
  tokens?: UsageTokens;
  durationMs?: number | null;
  createdAt?: Date;
};

/** Best-effort: usage logging must never break an import. */
export async function recordAiUsage(input: RecordAiUsageInput): Promise<void> {
  try {
    const createdAt = input.createdAt ?? new Date();
    const tokens = input.tokens ?? {};
    const inputTokens = tokens.inputTokens ?? null;
    const outputTokens = tokens.outputTokens ?? null;
    const totalTokens =
      tokens.totalTokens ??
      (inputTokens !== null || outputTokens !== null
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : null);
    const estimatedCostUsd =
      input.status === "SUCCESS"
        ? estimateUsageCostUsd(input.model, tokens, createdAt)
        : null;

    await prisma.aiUsageEvent.create({
      data: {
        ownerId: input.ownerId,
        importId: input.importId ?? null,
        kind: input.kind,
        provider: input.provider,
        model: input.model,
        status: input.status,
        inputTokens,
        outputTokens,
        totalTokens,
        cacheHitTokens: tokens.cacheHitTokens ?? null,
        cacheMissTokens: tokens.cacheMissTokens ?? null,
        estimatedCostUsd,
        durationMs: input.durationMs ?? null,
        createdAt,
      },
    });
  } catch (error) {
    console.error("[ai-usage] could not record AI usage", error);
  }
}

export type AiUsageEventDto = {
  id: string;
  kind: string;
  provider: string;
  model: string;
  status: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cacheHitTokens: number | null;
  cacheMissTokens: number | null;
  estimatedCostUsd: number | null;
  durationMs: number | null;
  createdAt: string;
  importId: string | null;
  owner: { username: string; displayName: string };
};

export type AiUsageDayDto = {
  date: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitTokens: number;
  estimatedCostUsd: number;
};

export type AiUsageDashboardDto = {
  totals: {
    calls: number;
    failedCalls: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheHitTokens: number;
    cacheMissTokens: number;
    estimatedCostUsd: number;
  };
  days: AiUsageDayDto[];
  recent: AiUsageEventDto[];
};

function numberOrZero(value: number | null | undefined): number {
  return value ?? 0;
}

export async function getAiUsageDashboard(
  options: { now?: Date; days?: number; recentLimit?: number } = {},
): Promise<AiUsageDashboardDto> {
  const now = options.now ?? new Date();
  const daysCount = Math.min(Math.max(Math.trunc(options.days ?? 30), 1), 90);
  const recentLimit = Math.min(Math.max(Math.trunc(options.recentLimit ?? 20), 1), 100);

  const dateKeys: string[] = [];
  for (let offset = daysCount - 1; offset >= 0; offset -= 1) {
    dateKeys.push(toDateInputValue(new Date(now.getTime() - offset * DAY_MS)));
  }
  const rangeStart = startOfZonedDay(dateKeys[0]);

  const [aggregate, failedCalls, dailyRows, recentRows] = await Promise.all([
    prisma.aiUsageEvent.aggregate({
      _count: { _all: true },
      _sum: {
        inputTokens: true,
        outputTokens: true,
        totalTokens: true,
        cacheHitTokens: true,
        cacheMissTokens: true,
        estimatedCostUsd: true,
      },
    }),
    prisma.aiUsageEvent.count({ where: { status: "FAILED" } }),
    prisma.aiUsageEvent.findMany({
      where: rangeStart ? { createdAt: { gte: rangeStart } } : {},
      select: {
        createdAt: true,
        inputTokens: true,
        outputTokens: true,
        totalTokens: true,
        cacheHitTokens: true,
        estimatedCostUsd: true,
      },
    }),
    prisma.aiUsageEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: recentLimit,
      include: { owner: { select: { username: true, displayName: true } } },
    }),
  ]);

  const byDay = new Map<string, AiUsageDayDto>();
  for (const key of dateKeys) {
    byDay.set(key, {
      date: key,
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      cacheHitTokens: 0,
      estimatedCostUsd: 0,
    });
  }
  for (const row of dailyRows) {
    const key = toDateInputValue(row.createdAt);
    const day = byDay.get(key);
    if (!day) continue;
    day.calls += 1;
    day.inputTokens += numberOrZero(row.inputTokens);
    day.outputTokens += numberOrZero(row.outputTokens);
    day.totalTokens += numberOrZero(row.totalTokens);
    day.cacheHitTokens += numberOrZero(row.cacheHitTokens);
    day.estimatedCostUsd += numberOrZero(row.estimatedCostUsd);
  }

  return {
    totals: {
      calls: aggregate._count._all,
      failedCalls,
      inputTokens: numberOrZero(aggregate._sum.inputTokens),
      outputTokens: numberOrZero(aggregate._sum.outputTokens),
      totalTokens: numberOrZero(aggregate._sum.totalTokens),
      cacheHitTokens: numberOrZero(aggregate._sum.cacheHitTokens),
      cacheMissTokens: numberOrZero(aggregate._sum.cacheMissTokens),
      estimatedCostUsd: numberOrZero(aggregate._sum.estimatedCostUsd),
    },
    days: [...byDay.values()].reverse(),
    recent: recentRows.map((row) => ({
      id: row.id,
      kind: row.kind,
      provider: row.provider,
      model: row.model,
      status: row.status,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      totalTokens: row.totalTokens,
      cacheHitTokens: row.cacheHitTokens,
      cacheMissTokens: row.cacheMissTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
      importId: row.importId,
      owner: row.owner,
    })),
  };
}
