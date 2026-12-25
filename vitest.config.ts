import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { createTestDatabase } from "./tests/helpers/postgres";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Integration tests run against a real, disposable Postgres database created fresh per run and
 * migrated with the same migrations the app uses. This keeps tests honest (real Prisma + real SQL)
 * without touching the development or production database.
 */
export default defineConfig(async () => {
  const testDatabaseUrl = await createTestDatabase("savora_test");
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
  process.env.AUTH_SECRET ??= "test-only-secret-value-0123456789abcdef";

  execFileSync(
    process.execPath,
    [path.join(rootDir, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"],
    {
      cwd: rootDir,
      env: { ...process.env, DATABASE_URL: testDatabaseUrl, DIRECT_URL: testDatabaseUrl },
      stdio: "pipe",
    },
  );

  return {
    test: {
      environment: "node",
      include: ["src/**/*.test.ts", "bot/**/*.test.ts"],
      // All files share one Postgres database; keep them serial.
      fileParallelism: false,
      testTimeout: 20_000,
    },
    resolve: {
      alias: { "@": path.join(rootDir, "src") },
    },
  };
});
