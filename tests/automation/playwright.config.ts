import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "@playwright/test";

import { automationPort } from "./support/automation-config";

const configDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(configDir, "../..");
const port = automationPort();
const baseURL = process.env.AUTOMATION_BASE_URL ?? `http://127.0.0.1:${port}`;
const externalServer = Boolean(process.env.AUTOMATION_BASE_URL);

export default defineConfig({
  testDir: path.join(configDir, "specs"),
  outputDir: path.join(rootDir, "test-results"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    // Default to the locally installed Google Chrome; set AUTOMATION_BROWSER_CHANNEL to another
    // Playwright channel (for example "chromium" after `npx playwright install chromium`).
    channel: process.env.AUTOMATION_BROWSER_CHANNEL ?? "chrome",
    headless: true,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: externalServer
    ? undefined
    : {
        command: `${JSON.stringify(process.execPath)} node_modules/tsx/dist/cli.mjs tests/automation/start-test-server.ts`,
        cwd: rootDir,
        url: `${baseURL}/api/health`,
        reuseExistingServer: false,
        timeout: 240_000,
        gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
      },
});
