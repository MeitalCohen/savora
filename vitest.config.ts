import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Integration tests run against a real SQLite file in the OS temp directory, created
 * fresh per run and migrated with the same migrations the app uses. This keeps tests
 * honest (real Prisma + real SQL) without touching the development database.
 */
const testDbDir = mkdtempSync(path.join(tmpdir(), "savora-test-"));
const testDatabaseUrl = `file:${path.join(testDbDir, "test.db")}`;

process.env.DATABASE_URL = testDatabaseUrl;
process.env.AUTH_SECRET ??= "test-only-secret-value-0123456789abcdef";

execFileSync(
  process.execPath,
  [path.join(rootDir, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"],
  { cwd: rootDir, env: { ...process.env, DATABASE_URL: testDatabaseUrl }, stdio: "pipe" },
);

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "bot/**/*.test.ts"],
    // A single SQLite file means one writer at a time.
    fileParallelism: false,
    testTimeout: 20_000,
  },
  resolve: {
    alias: { "@": path.join(rootDir, "src") },
  },
});
