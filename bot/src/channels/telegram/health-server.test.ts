import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createHealthServer } from "./health-server";

let server: Server | null = null;

afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  server = null;
});

async function startHealthServer(): Promise<string> {
  server = createHealthServer();
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe("createHealthServer", () => {
  it("serves /healthz and no webhook route", async () => {
    const base = await startHealthServer();
    const health = await fetch(`${base}/healthz`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({
      ok: true,
      service: "telegram-bot",
      transport: "polling",
    });
    expect((await fetch(`${base}/webhook`, { method: "POST" })).status).toBe(404);
  });
});
