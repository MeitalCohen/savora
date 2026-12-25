import { readFileSync } from "node:fs";

import pg from "pg";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Reads one key from the local .env file without loading the rest of the file into process.env.
 * Loading all of .env during tests would make test results depend on the developer's local
 * `MCP_OAUTH_SIGNING_KEY`, `TELEGRAM_*`, etc.
 */
function localEnvValue(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    const text = readFileSync(".env", "utf8");
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line === "" || line.startsWith("#") || !line.startsWith(`${name}=`)) continue;
      let value = line.slice(name.length + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return value;
    }
  } catch {
    // No .env file (CI sets TEST_DATABASE_URL explicitly).
  }
  return undefined;
}

/**
 * Creates a fresh, disposable Postgres database for a test run and returns its connection URL.
 *
 * `TEST_DATABASE_URL` is the explicit escape hatch for CI / a dedicated test server: it is treated
 * as an admin connection and the named database is dropped and recreated. Without it, the local
 * `DATABASE_URL` is used, but only when it points at localhost so a test run can never wipe a
 * remote (e.g. Supabase production) database.
 */
export async function createTestDatabase(databaseName: string): Promise<string> {
  if (!/^[a-z][a-z0-9_]*$/.test(databaseName)) {
    throw new Error(`Invalid test database name: ${databaseName}`);
  }

  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  const baseUrl = testDatabaseUrl ?? localEnvValue("DATABASE_URL");
  if (!baseUrl) {
    throw new Error(
      "Set TEST_DATABASE_URL (or DATABASE_URL for a local Postgres) before running tests.",
    );
  }

  if (!testDatabaseUrl && !LOCAL_HOSTS.has(new URL(baseUrl).hostname)) {
    throw new Error(
      "Refusing to run tests against a remote DATABASE_URL. Set TEST_DATABASE_URL to a disposable test server.",
    );
  }

  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }

  const testUrl = new URL(baseUrl);
  testUrl.pathname = `/${databaseName}`;
  return testUrl.toString();
}
