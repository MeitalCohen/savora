import "dotenv/config";

import { createTelegramRuntime } from "./channels/telegram/runtime";
import { createCallbackRegistry } from "./callbacks";
import { readBotConfig, type BotSettings } from "./config";
import { createChannelRegistry } from "./core/channel-registry";
import type { BotChannelRuntime } from "./core/runtime";
import {
  reconcilePendingImportRequests,
  resetInterruptedNotifications,
} from "./features/import/notifications";
import { getBotMessages } from "./i18n";
import { prisma } from "@/server/db";

function log(message: string, error?: unknown): void {
  if (error === undefined) console.log(message);
  else console.error(message, error);
}

async function main(): Promise<void> {
  const loaded = readBotConfig();
  if (!loaded.ok) {
    console.error(`[bot] invalid configuration:\n- ${loaded.errors.join("\n- ")}`);
    process.exitCode = 1;
    return;
  }

  const config = loaded.config;
  const settings: BotSettings = config;
  const messages = getBotMessages(config.locale);
  const callbacks = createCallbackRegistry();

  // Runtimes served by this process. Adding a channel (e.g. WhatsApp) means appending its own
  // runtime here; the host and notification code below are channel-neutral.
  const runtimes: BotChannelRuntime[] = [
    createTelegramRuntime({ config, messages, callbacks, log }),
  ];
  const channels = createChannelRegistry(runtimes.map((runtime) => runtime.channel));
  const notificationContext = {
    config: settings,
    messages,
    channels,
    log,
  };

  const resetCount = await resetInterruptedNotifications(channels);
  if (resetCount > 0) {
    log(`[bot] re-queued ${resetCount} notification(s) interrupted by a previous shutdown`);
  }

  // Reconcile completed/failed jobs into chat messages, including sends that failed earlier.
  let reconciling = false;
  const reconcile = async (): Promise<void> => {
    if (reconciling) return;
    reconciling = true;
    try {
      const delivered = await reconcilePendingImportRequests(notificationContext);
      if (delivered > 0) log(`[bot] delivered ${delivered} pending import result(s)`);
    } catch (error) {
      log("[bot] notification reconciler failed", error);
    } finally {
      reconciling = false;
    }
  };
  const reconcileTimer = setInterval(() => void reconcile(), config.reconcileIntervalMs);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`[bot] ${signal} received, shutting down`);
    clearInterval(reconcileTimer);
    for (const runtime of runtimes) {
      try {
        await runtime.stop();
      } catch (error) {
        log(`[bot] failed to stop channel "${runtime.name}"`, error);
      }
    }
    await prisma.$disconnect();
    process.exit(0);
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => void shutdown(signal));
  }

  let started = 0;
  for (const runtime of runtimes) {
    try {
      await runtime.start();
      started += 1;
    } catch (error) {
      log(`[bot] channel "${runtime.name}" failed to start; continuing without it`, error);
      await runtime.stop().catch(() => undefined);
    }
  }

  if (started === 0) {
    clearInterval(reconcileTimer);
    await prisma.$disconnect();
    process.exitCode = 1;
    return;
  }

  await reconcile();
}

main().catch(async (error: unknown) => {
  console.error("[bot] fatal error", error);
  try {
    await prisma.$disconnect();
  } catch {
    // ignore disconnect failures during a fatal exit
  }
  process.exitCode = 1;
});
