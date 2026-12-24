import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createTelegramWebhookServer } from "./webhook-server";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  server = null;
});

async function startServer(updates: unknown[]): Promise<string> {
  server = createTelegramWebhookServer({
    webhookPath: "/webhook",
    secret: "test-secret-0123456789",
    onUpdate: async (update) => {
      updates.push(update);
    },
    log: () => {},
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe("createTelegramWebhookServer", () => {
  it("serves a health check", async () => {
    const base = await startServer([]);
    const response = await fetch(`${base}/healthz`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, service: "telegram-bot" });
  });

  it("rejects a webhook call without the secret header", async () => {
    const base = await startServer([]);
    const response = await fetch(`${base}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ update_id: 1 }),
    });
    expect(response.status).toBe(401);
  });

  it("accepts a valid update and passes it to the handler", async () => {
    const updates: unknown[] = [];
    const base = await startServer(updates);
    const payload = { update_id: 1, message: { text: "hi" } };
    const response = await fetch(`${base}/webhook`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": "test-secret-0123456789",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    expect(updates).toEqual([payload]);
  });

  it("returns 404 for other paths and 405 for non-POST webhook calls", async () => {
    const base = await startServer([]);
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    expect((await fetch(`${base}/webhook`)).status).toBe(405);
  });
});
