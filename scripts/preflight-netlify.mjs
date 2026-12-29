#!/usr/bin/env node
/**
 * Preflight for the Netlify + Supabase deployment (also run automatically by `npm run
 * build:netlify`). Validates the environment variables Netlify needs before migrations/build run.
 *
 *   npm run deploy:check:netlify
 *
 * Exit code 0 = ready (warnings may remain), 1 = at least one blocking problem.
 */
const errors = [];
const warnings = [];
const passed = [];

const env = process.env;
const value = (name) => (env[name] ?? "").trim();

const PLACEHOLDER_PATTERNS = [
  /replace[-_ ]?me/i,
  /choose[-_ ]?a[-_ ]?real/i,
  /change[-_ ]?me/i,
  /^your[-_ ]/i,
  /^<.+>$/,
  /^example\b/i,
  /^secret$/i,
  /^password$/i,
];

function isPlaceholder(raw) {
  const text = raw.trim();
  if (text === "") return true;
  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return new Set(text).size < 8;
}

function fail(name, message) {
  errors.push(`${name}: ${message}`);
}
function warn(name, message) {
  warnings.push(`${name}: ${message}`);
}
function ok(name) {
  passed.push(name);
}

function requirePostgresUrl(name, { required = true } = {}) {
  const raw = value(name);
  if (raw === "" && !required) return;
  if (raw === "" || isPlaceholder(raw)) {
    fail(name, "is missing or still a placeholder. Use a Supabase postgresql:// URL.");
  } else if (!/^postgres(?:ql)?:\/\//.test(raw)) {
    fail(name, "must be a postgresql:// URL.");
  } else {
    ok(name);
  }
}

requirePostgresUrl("DATABASE_URL");
requirePostgresUrl("DIRECT_URL");

const appBaseUrl = value("APP_BASE_URL");
if (appBaseUrl === "") {
  fail("APP_BASE_URL", "is required (the public HTTPS origin, e.g. https://<site>.netlify.app).");
} else {
  let parsed = null;
  try {
    parsed = new URL(appBaseUrl);
  } catch {
    parsed = null;
  }
  if (!parsed || parsed.protocol !== "https:") {
    fail("APP_BASE_URL", "must be the public HTTPS origin (no trailing slash).");
  } else if (appBaseUrl.endsWith("/")) {
    fail("APP_BASE_URL", "must not end with a trailing slash.");
  } else {
    ok("APP_BASE_URL");
  }
}

const authSecret = value("AUTH_SECRET");
if (isPlaceholder(authSecret)) {
  fail("AUTH_SECRET", "is missing or a placeholder. Generate one: openssl rand -base64 32");
} else if (authSecret.length < 32) {
  fail("AUTH_SECRET", "must be at least 32 characters.");
} else {
  ok("AUTH_SECRET");
}

const mcpKey = value("MCP_OAUTH_SIGNING_KEY");
if (mcpKey === "" || isPlaceholder(mcpKey)) {
  warn(
    "MCP_OAUTH_SIGNING_KEY",
    "is missing/a placeholder; Muse OAuth sign-in is disabled (personal tokens still work). Generate an RSA key: openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048.",
  );
} else if (!mcpKey.includes("PRIVATE KEY")) {
  warn("MCP_OAUTH_SIGNING_KEY", "does not look like a PEM private key; Muse OAuth will fail.");
} else {
  ok("MCP_OAUTH_SIGNING_KEY");
}

if (value("MCP_OAUTH_REDIRECT_HOSTS") === "") {
  warn(
    "MCP_OAUTH_REDIRECT_HOSTS",
    "is empty; Muse Dynamic Client Registration callbacks may be rejected. Use the default agent.meta.ai,muse.ai,platform.muse.ai.",
  );
}

const signup = (value("SIGNUP_ENABLED") || "true").toLowerCase();
if (["false", "0", "no", "off"].includes(signup)) {
  ok("SIGNUP_ENABLED");
} else {
  warn(
    "SIGNUP_ENABLED",
    "is not disabled; anyone who can reach the site can register. Set SIGNUP_ENABLED=false for a private deployment.",
  );
}

if (value("SEED_USERNAME") === "" || value("SEED_PASSWORD") === "") {
  warn(
    "SEED_*",
    "SEED_USERNAME/SEED_EMAIL/SEED_PASSWORD are not fully set; the first build needs them to create the first admin (later builds skip when accounts exist).",
  );
} else {
  ok("SEED_*");
}

if (value("TELEGRAM_BOT_USERNAME") === "") {
  warn(
    "TELEGRAM_BOT_USERNAME",
    "is not set; the website's Telegram connect link will be incomplete (Savi itself runs on the bot host).",
  );
}

const maintenanceSecret = value("MAINTENANCE_CRON_SECRET") || value("CRON_SECRET");
if (isPlaceholder(maintenanceSecret)) {
  warn(
    "MAINTENANCE_CRON_SECRET",
    "is not set; the scheduled maintenance function will skip. Set it (openssl rand -base64 32) so stale imports and retention sweeps run without the worker.",
  );
} else {
  ok("MAINTENANCE_CRON_SECRET");
}

if (value("DEEPSEEK_API_KEY") === "" || isPlaceholder(value("DEEPSEEK_API_KEY"))) {
  console.log("[preflight-netlify] DeepSeek fallback disabled (optional).");
}

console.log("\nSavora Netlify preflight");
console.log(`  passed:   ${passed.length}`);
console.log(`  warnings: ${warnings.length}`);
console.log(`  errors:   ${errors.length}\n`);
for (const item of warnings) console.log(`  WARN  ${item}`);
for (const item of errors) console.log(`  ERROR ${item}`);

if (errors.length > 0) {
  console.log("\nNot ready to deploy: fix the errors above, then run the check again.");
  process.exit(1);
}
console.log("\nReady to deploy.");
