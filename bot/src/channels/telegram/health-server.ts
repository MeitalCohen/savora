import { createServer, type Server } from "node:http";

import { requestUrl, sendJson } from "../../core/http";

const HEALTH_PATH = "/healthz";

/**
 * Minimal HTTP server used in polling mode. Polling does not need a public route, so only the
 * container health probe is served; the webhook endpoint does not exist in this mode.
 */
export function createHealthServer(): Server {
  return createServer((req, res) => {
    const url = requestUrl(req);
    if (req.method === "GET" && url.pathname === HEALTH_PATH) {
      sendJson(res, 200, { ok: true, service: "telegram-bot", transport: "polling" });
      return;
    }
    sendJson(res, 404, { ok: false, error: "not found" });
  });
}
