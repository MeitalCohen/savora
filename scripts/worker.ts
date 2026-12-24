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
import { purgeOldActivity } from "@/server/activity/service";
import { processImportJob } from "@/server/import/pipeline";
import { closeRabbitMqEventPublisher } from "@/server/events/rabbitmq";
import { processPendingBotImportEvents } from "@/server/events/service";
import { findNextPendingJob } from "@/server/import/service";
import { processConversationImport } from "@/server/import/conversation/processor";
import {
  findNextPendingConversationImport,
  purgeExpiredConversationImports,
} from "@/server/import/conversation/service";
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

      const conversationImport = await findNextPendingConversationImport(
        new Date(Date.now() - STALE_AFTER_MS),
      );
      if (conversationImport) {
        const startedAt = Date.now();
        await processConversationImport(conversationImport.id, { allowStaleMs: STALE_AFTER_MS });
        console.log(
          `[worker] conversation import ${conversationImport.id} finished in ${Date.now() - startedAt}ms`,
        );
        handled = true;
      }

      const purgedConversations = await purgeExpiredConversationImports();
      if (purgedConversations > 0) {
        console.log(`[worker] purged ${purgedConversations} expired conversation import(s)`);
      }

      const purgedActivity = await purgeOldActivity();
      if (purgedActivity > 0) {
        console.log(`[worker] purged ${purgedActivity} old activity row(s)`);
      }

      // Retry bot import events that could not be published to RabbitMQ (and recover rows stuck
      // in SENDING after a crash).
      const events = await processPendingBotImportEvents();
      if (events.published > 0 || events.failed > 0 || events.retrying > 0) {
        console.log(
          `[worker] bot events: published ${events.published}, retrying ${events.retrying}, failed ${events.failed}`,
        );
      }
    } catch (error) {
      console.error("[worker] loop error", error);
    }

    if (!handled) await sleep(POLL_INTERVAL_MS);
  }

  await closeRabbitMqEventPublisher();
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
