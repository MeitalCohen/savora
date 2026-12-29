/**
 * Standalone maintenance worker (optional backstop).
 *
 * The website now handles the same maintenance work itself: recovery runs while a pending import
 * is being polled and from the scheduled `/api/cron/maintenance` endpoint, and retention sweeps
 * run on the relevant pages plus that endpoint. This loop remains for self-hosted deployments
 * that want an always-on process (and for RabbitMQ outbox retries when no scheduler is set up).
 * The shared pass lives in `src/server/maintenance/service.ts`.
 *
 *   npm run worker
 */
import "dotenv/config";

import { prisma } from "@/server/db";
import { closeRabbitMqEventPublisher } from "@/server/events/rabbitmq";
import { runMaintenancePass } from "@/server/maintenance/service";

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
      const startedAt = Date.now();
      const result = await runMaintenancePass({
        staleAfterMs: STALE_AFTER_MS,
      });

      if (result.importJobs.length > 0 || result.conversationImports.length > 0) {
        handled = true;
        console.log(
          `[worker] processed ${result.importJobs.length} import job(s) and ${result.conversationImports.length} conversation import(s) in ${Date.now() - startedAt}ms`,
        );
      }

      if (result.purged.trash > 0) {
        console.log(`[worker] purged ${result.purged.trash} expired trashed recipe(s)`);
      }
      if (result.purged.conversationImports > 0) {
        console.log(
          `[worker] purged ${result.purged.conversationImports} expired conversation import(s)`,
        );
      }
      if (result.purged.activity > 0) {
        console.log(`[worker] purged ${result.purged.activity} old activity row(s)`);
      }

      const events = result.botEvents;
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
