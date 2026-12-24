/**
 * Starts an isolated Savora server for the UI automation suite:
 *   - fresh SQLite database in the OS temp directory (the app's real migrations are applied)
 *   - a seeded automation account from AUTOMATION_USERNAME / AUTOMATION_PASSWORD
 *   - `next dev` on AUTOMATION_PORT (default 3210), using a separate .next-automation cache
 *
 * Playwright's webServer launches this script and waits for /api/health.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { automationCredentials, automationPort } from "./support/automation-config";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = automationPort();
const baseUrl = `http://127.0.0.1:${port}`;

// A fresh DB per run. Keeping it in a dedicated ignored directory (instead of the OS temp dir)
// means the next run always cleans up even if Playwright hard-kills this process on teardown.
const stateDir = path.join(rootDir, ".automation");
rmSync(stateDir, { recursive: true, force: true });
mkdirSync(stateDir, { recursive: true });
const databaseUrl = `file:${path.join(stateDir, "automation.db")}`;
const { username, email, password } = automationCredentials();

const env: NodeJS.ProcessEnv = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  AUTH_SECRET: process.env.AUTH_SECRET ?? "automation-only-secret-0123456789abcdef",
  SEED_USERNAME: username,
  SEED_EMAIL: email,
  SEED_PASSWORD: password,
  SEED_DISPLAY_NAME: "Automation",
  APP_BASE_URL: baseUrl,
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_DIST_DIR: ".next-automation",
  // Keep the deterministic path only: the flow under test never opts into AI.
  AI_PROVIDER: "",
};

function runStep(label: string, args: string[]): void {
  const result = spawnSync(process.execPath, args, {
    cwd: rootDir,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error(`[automation] ${label} failed (exit ${result.status ?? "unknown"})`);
    process.exit(result.status ?? 1);
  }
}

runStep("prisma migrate deploy", [
  path.join(rootDir, "node_modules", "prisma", "build", "index.js"),
  "migrate",
  "deploy",
]);
runStep("seed automation account", [
  path.join(rootDir, "node_modules", "tsx", "dist", "cli.mjs"),
  path.join(rootDir, "prisma", "seed.ts"),
]);

const next = spawn(
  process.execPath,
  [
    path.join(rootDir, "node_modules", "next", "dist", "bin", "next"),
    "dev",
    "--port",
    String(port),
    "--hostname",
    "127.0.0.1",
  ],
  { cwd: rootDir, env, stdio: "inherit" },
);

let stopping = false;
function stop(signal: NodeJS.Signals): void {
  if (stopping) return;
  stopping = true;
  next.kill(signal);
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

next.on("exit", (code) => {
  rmSync(stateDir, { recursive: true, force: true });
  process.exit(code ?? 0);
});
