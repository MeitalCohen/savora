import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";

import { TELEGRAM_WEBHOOK_SECRET_HEADER } from "../../config";
import {
  BodyTooLargeError,
  MAX_WEBHOOK_BODY_BYTES,
  headerValue,
  readBody,
  requestUrl,
  secretsEqual,
  sendJson,
} from "../../core/http";

const HEALTH_PATH = "/healthz";

export type TelegramWebhookServerOptions = {
  webhookPath: string;
  secret: string;
  /** Called after secret/size/JSON validation. Throwing makes the server answer 500. */
  onUpdate: (update: unknown) => Promise<void>;
  log?: (message: string, error?: unknown) => void;
};

/**
 * Small standalone HTTP server for Telegram webhooks.
 *
 * Security comes from Telegram's secret-token header plus the size cap; the bot is single-user,
 * so no IP allow-list is maintained. A 500 response lets Telegram retry a transient failure;
 * ignored/unrecognized updates are acknowledged with 200 so they are not redelivered forever.
 */
export function createTelegramWebhookServer(
  options: TelegramWebhookServerOptions,
): Server {
  const log = options.log ?? ((message: string, error?: unknown) => console.error(message, error ?? ""));

  return createServer((req, res) => {
    void handleRequest(req, res, options, log).catch((error: unknown) => {
      log("[bot] unhandled webhook server error", error);
      if (!res.headersSent) sendJson(res, 500, { ok: false });
      else res.end();
    });
  });
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  options: TelegramWebhookServerOptions,
  log: (message: string, error?: unknown) => void,
): Promise<void> {
  const url = requestUrl(req);

  if (req.method === "GET" && url.pathname === HEALTH_PATH) {
    sendJson(res, 200, { ok: true, service: "telegram-bot" });
    return;
  }

  if (url.pathname !== options.webhookPath) {
    sendJson(res, 404, { ok: false, error: "not found" });
    return;
  }
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    sendJson(res, 405, { ok: false, error: "method not allowed" });
    return;
  }

  const providedSecret = headerValue(req.headers[TELEGRAM_WEBHOOK_SECRET_HEADER]);
  if (!providedSecret || !secretsEqual(providedSecret, options.secret)) {
    sendJson(res, 401, { ok: false, error: "unauthorized" });
    return;
  }

  let rawBody: string;
  try {
    rawBody = await readBody(req, MAX_WEBHOOK_BODY_BYTES);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      sendJson(res, 413, { ok: false, error: "payload too large" });
      return;
    }
    log("[bot] failed to read webhook body", error);
    sendJson(res, 400, { ok: false, error: "bad request" });
    return;
  }

  let update: unknown;
  try {
    update = JSON.parse(rawBody) as unknown;
  } catch {
    sendJson(res, 400, { ok: false, error: "invalid json" });
    return;
  }

  try {
    await options.onUpdate(update);
    sendJson(res, 200, { ok: true });
  } catch (error) {
    log("[bot] webhook update handling failed", error);
    sendJson(res, 500, { ok: false, error: "internal error" });
  }
}
