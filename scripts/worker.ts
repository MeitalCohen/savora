/**
 * Import worker.
 *
 * The website processes imports in-process via `after()`, which is fast but best-effort. This
 * loop is the durability backstop: it picks up jobs that were never started (QUEUED) or were
 * interrupted mid-flight (stale RUNNING) and runs the same pipeline. No Redis, no extra
 * infrastructure — the `ImportJob` table is the queue, and the pipeline's atomic claim
 * guarantees a job is never processed twice.
 *
 *   npm run worker
 */
import "dotenv/config";

import { prisma } from "@/server/db";
import { processImportJob } from "@/server/import/pipeline";
import { findNextPendingJob } from "@/server/import/service";
import { purgeExpiredTrash } from "@/server/recipes/service";

const POLL_INTERVAL_MS = positiveInt(process.env.WORKER_POLL_INTERVAL_MS, 2_000);
const STALE_AFTER_MS = positiveInt(process.env.WORKER_STALE_AFTER_MS, 120_000);

let shouldRun = true;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    shouldRun = false;
  });
}

async function main(): Promise<void> {
  console.log(
    `[worker] started — polling every ${POLL_INTERVAL_MS}ms, reclaiming jobs older than ${STALE_AFTER_MS}ms`,
  );

  while (shouldRun) {
    let handled = false;

    try {
      const job = await findNextPendingJob(new Date(Date.now() - STALE_AFTER_MS));

      if (job) {
        const startedAt = Date.now();
        await processImportJob(job.id, { allowStaleMs: STALE_AFTER_MS });
        console.log(`[worker] ${job.id} finished in ${Date.now() - startedAt}ms`);
        handled = true;
      }
      const purged = await purgeExpiredTrash();
      if (purged > 0) console.log(`[worker] purged ${purged} expired trashed recipe(s)`);
    } catch (error) {
      console.error("[worker] loop error", error);
    }

    if (!handled) await sleep(POLL_INTERVAL_MS);
  }

  await prisma.$disconnect();
  console.log("[worker] stopped");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
