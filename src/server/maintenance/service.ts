import { purgeOldActivity } from "@/server/activity/service";
import { purgePasswordResetTokens } from "@/server/auth/password-reset";
import type { BotEventDispatchStats } from "@/server/events/service";
import { processPendingBotImportEvents } from "@/server/events/service";
import { processConversationImport } from "@/server/import/conversation/processor";
import {
  findNextPendingConversationImport,
  purgeExpiredConversationImports,
} from "@/server/import/conversation/service";
import { processImportJob } from "@/server/import/pipeline";
import { findNextPendingJob } from "@/server/import/service";
import { purgeExpiredTrash } from "@/server/recipes/service";

/**
 * Maintenance work that used to live exclusively in the standalone worker process.
 *
 * Two paths call this:
 * - the protected cron endpoint (`/api/cron/maintenance`) on a schedule, and
 * - the worker loop (`scripts/worker.ts`) when a self-hosted deployment still wants one.
 *
 * Recovery is only a backstop: every import is already started in-process right after
 * submission (`after()`). The pipeline's atomic claim makes it safe for the website, the cron
 * endpoint, and a worker to race over the same row; only one caller can claim it.
 */

export const DEFAULT_MAINTENANCE_STALE_AFTER_MS = 120_000;
export const DEFAULT_MAINTENANCE_LIMIT = 3;
const MAX_MAINTENANCE_LIMIT = 25;

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Jobs older than this are considered abandoned mid-flight and may be reclaimed. */
export function maintenanceStaleAfterMs(
  env: Record<string, string | undefined> = process.env,
): number {
  return positiveInt(env.WORKER_STALE_AFTER_MS, DEFAULT_MAINTENANCE_STALE_AFTER_MS);
}

export type MaintenancePassOptions = {
  now?: Date;
  staleAfterMs?: number;
  /**
   * Maximum URL imports and maximum conversation imports processed in this pass. Kept small so
   * a serverless invocation returning after the response finishes within its duration limit.
   */
  limit?: number;
};

export type MaintenancePassResult = {
  importJobs: string[];
  conversationImports: string[];
  purged: {
    trash: number;
    conversationImports: number;
    activity: number;
    passwordResetTokens: number;
  };
  botEvents: BotEventDispatchStats;
};

async function recoverPendingRows(options: {
  find: () => Promise<{ id: string } | null>;
  process: (id: string) => Promise<void>;
  limit: number;
  label: string;
}): Promise<string[]> {
  const processed: string[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < options.limit; index += 1) {
    const row = await options.find();
    if (!row) break;
    // If processing failed before the row was claimed, the same row would come back forever.
    if (seen.has(row.id)) break;
    seen.add(row.id);

    try {
      await options.process(row.id);
    } catch (error) {
      // The pipeline persists its own failures; this only catches errors outside that handler
      // (for example a database outage while claiming).
      console.error(`[maintenance] ${options.label} ${row.id} recovery failed`, error);
    }
    processed.push(row.id);
  }

  return processed;
}

/**
 * One bounded maintenance pass: recover queued/stale imports, enforce retention windows, and
 * retry due bot events when RabbitMQ is configured. Safe to run concurrently.
 */
export async function runMaintenancePass(
  options: MaintenancePassOptions = {},
): Promise<MaintenancePassResult> {
  const now = options.now ?? new Date();
  const staleAfterMs = options.staleAfterMs ?? maintenanceStaleAfterMs();
  const requestedLimit = Math.trunc(options.limit ?? DEFAULT_MAINTENANCE_LIMIT);
  const limit =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, MAX_MAINTENANCE_LIMIT)
      : DEFAULT_MAINTENANCE_LIMIT;
  const staleBefore = new Date(now.getTime() - staleAfterMs);

  const importJobs = await recoverPendingRows({
    find: () => findNextPendingJob(staleBefore),
    process: (id) =>
      processImportJob(id, { allowStaleMs: staleAfterMs }, { now: () => now }),
    limit,
    label: "import job",
  });

  const conversationImports = await recoverPendingRows({
    find: () => findNextPendingConversationImport(staleBefore),
    process: (id) =>
      processConversationImport(id, { allowStaleMs: staleAfterMs }, { now: () => now }),
    limit,
    label: "conversation import",
  });

  const [trash, purgedConversationImports, activity, passwordResetTokens] = await Promise.all([
    purgeExpiredTrash(now),
    purgeExpiredConversationImports(now),
    purgeOldActivity(now),
    purgePasswordResetTokens(now),
  ]);

  const botEvents = await processPendingBotImportEvents({ now });

  return {
    importJobs,
    conversationImports,
    purged: {
      trash,
      conversationImports: purgedConversationImports,
      activity,
      passwordResetTokens,
    },
    botEvents,
  };
}

/**
 * Targeted recovery for one pending import, used while a user is looking at its progress page
 * (or polling its status). The stale delay makes this harmless while another process is
 * actively working on the same job.
 */
export async function recoverPendingImportJob(jobId: string): Promise<void> {
  try {
    await processImportJob(jobId, { allowStaleMs: maintenanceStaleAfterMs() });
  } catch (error) {
    console.error(`[maintenance] import job ${jobId} recovery failed`, error);
  }
}

/** Targeted recovery for one pending conversation import. */
export async function recoverPendingConversationImport(importId: string): Promise<void> {
  try {
    await processConversationImport(importId, { allowStaleMs: maintenanceStaleAfterMs() });
  } catch (error) {
    console.error(`[maintenance] conversation import ${importId} recovery failed`, error);
  }
}
