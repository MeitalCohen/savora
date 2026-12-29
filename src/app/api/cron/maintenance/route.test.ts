import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { GET, POST } from "./route";

const SECRET = "test-maintenance-secret-0123456789abcdef";
const ENV_KEYS = ["MAINTENANCE_CRON_SECRET", "CRON_SECRET", "RABBITMQ_URL"] as const;
const originalEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(async () => {
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
  setEnv("MAINTENANCE_CRON_SECRET", undefined);
  setEnv("CRON_SECRET", undefined);
  setEnv("RABBITMQ_URL", undefined);
});

afterEach(() => {
  for (const key of ENV_KEYS) setEnv(key, originalEnv[key]);
});

function request(path = "/api/cron/maintenance", init?: RequestInit): Request {
  return new Request(`http://localhost${path}`, init);
}

describe("maintenance cron endpoint", () => {
  it("stays disabled until a secret is configured", async () => {
    const response = await GET(request());
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: "maintenance-disabled" });
  });

  it("rejects missing or wrong credentials", async () => {
    setEnv("MAINTENANCE_CRON_SECRET", SECRET);

    const missing = await POST(
      request("/api/cron/maintenance?sync=1", { method: "POST" }),
    );
    expect(missing.status).toBe(401);

    const wrong = await POST(
      request("/api/cron/maintenance?sync=1", {
        method: "POST",
        headers: { authorization: "Bearer not-the-secret" },
      }),
    );
    expect(wrong.status).toBe(401);
  });

  it("accepts the bearer token or the header secret", async () => {
    setEnv("MAINTENANCE_CRON_SECRET", SECRET);

    const viaBearer = await POST(
      request("/api/cron/maintenance?sync=1", {
        method: "POST",
        headers: { authorization: `Bearer ${SECRET}` },
      }),
    );
    expect(viaBearer.status).toBe(200);
    await expect(viaBearer.json()).resolves.toMatchObject({
      ok: true,
      result: { importJobs: [], conversationImports: [] },
    });

    const viaHeader = await GET(
      request("/api/cron/maintenance?sync=1", {
        headers: { "x-maintenance-secret": SECRET },
      }),
    );
    expect(viaHeader.status).toBe(200);
  });

  it("accepts CRON_SECRET as a fallback name", async () => {
    setEnv("CRON_SECRET", SECRET);

    const response = await POST(
      request("/api/cron/maintenance?sync=1", {
        method: "POST",
        headers: { authorization: `Bearer ${SECRET}` },
      }),
    );
    expect(response.status).toBe(200);
  });
});
