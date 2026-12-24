export const TELEGRAM_POLL_TIMEOUT_SECONDS = 30;
export const TELEGRAM_POLL_RETRY_DELAY_MS = 5_000;
export const TELEGRAM_ALLOWED_UPDATES = ["message", "callback_query"];

export type TelegramPollingApi = {
  getUpdates(input: {
    offset?: number;
    timeout: number;
    allowedUpdates: string[];
    signal?: AbortSignal;
  }): Promise<unknown[]>;
};

export type TelegramPollingOptions = {
  api: TelegramPollingApi;
  onUpdate: (update: unknown) => Promise<void>;
  log: (message: string, error?: unknown) => void;
  signal: AbortSignal;
  timeoutSeconds?: number;
  retryDelayMs?: number;
  /** Injectable for tests; defaults to an abort-aware timer. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
};

/**
 * Telegram long polling.
 *
 * This is the default transport because it needs no public URL, tunnel, or reverse proxy. The
 * offset only advances after an update is handled, so a transient handler failure retries that
 * update instead of dropping it. The caller must remove any existing webhook first
 * (`deleteWebhook`) or Telegram answers getUpdates with a conflict.
 */
export async function runTelegramPolling(options: TelegramPollingOptions): Promise<void> {
  const timeoutSeconds = options.timeoutSeconds ?? TELEGRAM_POLL_TIMEOUT_SECONDS;
  const retryDelayMs = options.retryDelayMs ?? TELEGRAM_POLL_RETRY_DELAY_MS;
  const sleep = options.sleep ?? sleepWithAbort;
  let offset: number | undefined;

  while (!options.signal.aborted) {
    let updates: unknown[];
    try {
      updates = await options.api.getUpdates({
        offset,
        timeout: timeoutSeconds,
        allowedUpdates: TELEGRAM_ALLOWED_UPDATES,
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal.aborted) break;
      options.log("[bot] getUpdates failed; retrying", error);
      await sleep(retryDelayMs, options.signal);
      continue;
    }

    let handlerFailed = false;
    for (const update of updates) {
      try {
        await options.onUpdate(update);
      } catch (error) {
        options.log("[bot] polled update handler failed; will retry", error);
        handlerFailed = true;
        break;
      }

      const updateId = updateIdOf(update);
      if (updateId !== null) offset = updateId + 1;
    }

    if (handlerFailed) await sleep(retryDelayMs, options.signal);
  }
}

function updateIdOf(update: unknown): number | null {
  if (typeof update !== "object" || update === null) return null;
  const id = (update as { update_id?: unknown }).update_id;
  return typeof id === "number" && Number.isFinite(id) ? id : null;
}

export function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };

    signal.addEventListener("abort", onAbort, { once: true });
  });
}
