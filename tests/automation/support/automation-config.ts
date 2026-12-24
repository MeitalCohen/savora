/**
 * Shared defaults for the UI automation suite.
 *
 * The Playwright config, the isolated test server script, and the specs all read the same
 * environment variables, so overriding credentials/port in one place keeps them in sync.
 */

export const DEFAULT_AUTOMATION_PORT = 3210;
export const DEFAULT_AUTOMATION_USERNAME = "automation";
export const DEFAULT_AUTOMATION_PASSWORD = "automation-password-123";

export function automationPort(): number {
  const raw = process.env.AUTOMATION_PORT;
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_AUTOMATION_PORT;
}

export function automationCredentials(): {
  username: string;
  email: string;
  password: string;
} {
  const username = process.env.AUTOMATION_USERNAME ?? DEFAULT_AUTOMATION_USERNAME;
  return {
    username,
    // Sign-in is by email; derive a stable address from the username unless overridden.
    email: process.env.AUTOMATION_EMAIL ?? `${username}@example.com`,
    password: process.env.AUTOMATION_PASSWORD ?? DEFAULT_AUTOMATION_PASSWORD,
  };
}
