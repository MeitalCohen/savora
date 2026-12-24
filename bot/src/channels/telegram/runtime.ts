import type { Server } from "node:http";

import { getBotCommandMenu } from "../../commands";
import type { BotConfig } from "../../config";
import type { CallbackRegistry } from "../../core/callbacks";
import type { BotChannelRuntime } from "../../core/runtime";
import { handleIncomingEvent } from "../../core/router";
import type { BotMessages } from "../../i18n/types";

import { createTelegramChannel } from "./adapter";
import { TelegramApi } from "./client";
import { createHealthServer } from "./health-server";
import { parseTelegramUpdate } from "./parse";
import { runTelegramPolling, sleepWithAbort } from "./polling";
import { createTelegramWebhookServer } from "./webhook-server";

const WEBHOOK_RETRY_MS = 60_000;
const DELETE_WEBHOOK_RETRY_MS = 5_000;

export type TelegramRuntimeInput = {
  config: BotConfig;
  messages: BotMessages;
  callbacks: CallbackRegistry;
  log: (message: string, error?: unknown) => void;
};

/**
 * Self-contained Telegram channel: outbound adapter, inbound webhook/polling transport, command
 * menu registration, health endpoint, and HTTP server. The host passes in shared settings and
 * the channel registry-independent pieces; nothing here is used by other channels.
 */
export function createTelegramRuntime(input: TelegramRuntimeInput): BotChannelRuntime {
  const { config, messages, callbacks, log } = input;
  const api = new TelegramApi({ token: config.token });
  const channel = createTelegramChannel(api);

  const stopController = new AbortController();
  let server: Server | null = null;
  let webhookTimer: ReturnType<typeof setInterval> | null = null;
  let pollingLoop: Promise<void> | null = null;
  let started = false;

  const onUpdate = async (rawUpdate: unknown): Promise<void> => {
    const event = parseTelegramUpdate(rawUpdate, channel.name);
    if (!event) return;
    await handleIncomingEvent(event, {
      channel,
      config,
      messages,
      callbacks,
      log,
    });
  };

  async function registerCommandMenu(): Promise<void> {
    try {
      await api.setMyCommands(getBotCommandMenu(messages));
      log("[bot] registered command menu (tappable / commands)");
    } catch (error) {
      // The command list is a convenience; polling/webhook must still start if Telegram rejects it.
      log("[bot] could not register command menu (continuing)", error);
    }
  }

  async function startWebhookTransport(): Promise<void> {
    let registered = false;
    const registerWebhook = async (): Promise<void> => {
      try {
        await api.setWebhook({
          url: config.webhookUrl,
          secretToken: config.webhookSecret,
          allowedUpdates: ["message", "callback_query"],
        });
        registered = true;
        log(`[bot] webhook registered: ${config.webhookUrl}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(`[bot] could not register webhook (will retry): ${message}`);
      }
    };

    await registerWebhook();
    webhookTimer = setInterval(() => {
      if (registered) return;
      void registerWebhook();
    }, WEBHOOK_RETRY_MS);
    webhookTimer.unref();
  }

  async function startPollingTransport(): Promise<void> {
    // Polling needs any previously registered webhook removed first. Retry until it succeeds
    // (or shutdown), then start the long-polling loop using the same update handler.
    const deleted = await deleteWebhookWithRetry(api, log, stopController.signal);
    if (!deleted || stopController.signal.aborted) return;

    pollingLoop = runTelegramPolling({
      api,
      onUpdate,
      log,
      signal: stopController.signal,
    }).catch((error: unknown) => {
      if (!stopController.signal.aborted) log("[bot] polling loop stopped unexpectedly", error);
    });
    log("[bot] polling Telegram for updates (no public URL required)");
    await pollingLoop;
  }

  return {
    name: channel.name,
    channel,
    async start() {
      if (started) return;
      started = true;

      await registerCommandMenu();

      server =
        config.transport === "webhook"
          ? createTelegramWebhookServer({
              webhookPath: config.webhookPath,
              secret: config.webhookSecret,
              log,
              onUpdate,
            })
          : createHealthServer();

      await listen(server, config);
      if (config.transport === "webhook") {
        log(`[bot] webhook server listening on ${config.host}:${config.port}${config.webhookPath}`);
      } else {
        log(`[bot] health server listening on ${config.host}:${config.port}/healthz (polling mode)`);
      }
      log(
        `[bot] transport=${config.transport}; locale=${config.locale}; recipe links point at ${config.appBaseUrl}`,
      );

      // Run the transport in the background so the host can start other channels. The listening
      // HTTP server and the host's reconcile timer keep the process alive.
      const transport =
        config.transport === "webhook" ? startWebhookTransport() : startPollingTransport();
      void transport.catch((error: unknown) => {
        if (!stopController.signal.aborted) log("[bot] telegram transport stopped unexpectedly", error);
      });
    },
    async stop() {
      stopController.abort();
      if (webhookTimer) {
        clearInterval(webhookTimer);
        webhookTimer = null;
      }
      if (pollingLoop) await pollingLoop.catch(() => undefined);
      if (server) {
        const closing = server;
        server = null;
        await new Promise<void>((resolve) => closing.close(() => resolve()));
      }
      started = false;
    },
  };
}

async function deleteWebhookWithRetry(
  api: TelegramApi,
  logFn: (message: string, error?: unknown) => void,
  signal: AbortSignal,
): Promise<boolean> {
  while (!signal.aborted) {
    try {
      await api.deleteWebhook();
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      const message = error instanceof Error ? error.message : String(error);
      logFn(`[bot] could not remove existing webhook (will retry): ${message}`);
      await sleepWithAbort(DELETE_WEBHOOK_RETRY_MS, signal);
    }
  }
  return false;
}

function listen(server: Server, config: BotConfig): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(config.port, config.host, () => {
      server.off("error", onError);
      resolve();
    });
  });
}
