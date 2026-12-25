#!/usr/bin/env node
/**
 * Preflight check for the production Docker Compose deployment.
 *
 * Catches the problems that otherwise only show up after `docker compose up`: unedited
 * placeholders, a weak or missing AUTH_SECRET, missing SEED_* credentials, a missing bot token,
 * or RabbitMQ credentials that cannot be embedded in RABBITMQ_URL.
 *
 *   npm run deploy:check                          # check ./.env (or the current environment)
 *   node scripts/preflight-deploy.mjs --env-file /path/to/.env
 *
 * Inside the deployment folder, without Node on the host, run it through the app image:
 *
 *   docker compose run --rm --no-deps app node scripts/preflight-deploy.mjs
 *
 * Exit code 0 = ready (warnings may remain), 1 = at least one blocking problem.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
let envFile = ".env";
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--env-file") {
    envFile = args[i + 1] ?? "";
    if (envFile === "") usage("--env-file requires a path");
    i += 1;
  } else if (arg === "-h" || arg === "--help") {
    usage();
  } else {
    usage(`Unknown option: ${arg}`);
  }
}

function usage(error) {
  if (error) console.error(error);
  console.log("Usage: node scripts/preflight-deploy.mjs [--env-file <path>]");
  process.exit(error ? 2 : 0);
}

const errors = [];
const warnings = [];
const passed = [];

function error(name, message) {
  errors.push(`${name}: ${message}`);
}
function warn(name, message) {
  warnings.push(`${name}: ${message}`);
}
function ok(name) {
  passed.push(name);
}

// Same rules as src/server/auth/secret.ts: long-but-published placeholders must fail closed.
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
function isPlaceholderText(value) {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}
function isPlaceholder(value) {
  const trimmed = value.trim();
  if (isPlaceholderText(trimmed)) return true;
  return new Set(trimmed).size < 8;
}

function parseEnvFile(text) {
  const parsed = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    parsed[match[1]] = value;
  }
  return parsed;
}

const resolvedEnvFile = path.resolve(process.cwd(), envFile);
const explicitEnvFile = args.includes("--env-file");
let fileEnv = {};
let envSource = resolvedEnvFile;

if (existsSync(resolvedEnvFile)) {
  fileEnv = parseEnvFile(readFileSync(resolvedEnvFile, "utf8"));
  const mode = statSync(resolvedEnvFile).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    warn(envFile, `is readable by other users (${mode.toString(8)}); run: chmod 600 ${envFile}`);
  }
} else if (explicitEnvFile) {
  error(envFile, "file not found.");
} else {
  // Running inside the app container (no .env file is baked into the image) or from a shell
  // that already exported the deployment variables: validate the environment directly.
  envSource = "process environment";
  if (!process.env.APP_BASE_URL) {
    error(
      envFile,
      "not found and no deployment environment is present. Run `cp .env.example .env` and edit it.",
    );
  }
}

// The environment wins over the file (same precedence as Docker Compose).
const env = { ...fileEnv, ...process.env };
const value = (name) => (env[name] ?? "").trim();

// --- Deployment files present -------------------------------------------------
// Runtime files that exist both in the deployment folder and inside the built app image
// (the Dockerfile and Compose file are intentionally absent from the image).
const requiredFiles = [
  "prisma/schema.prisma",
  "prisma/seed.ts",
  "scripts/start-app.sh",
  "scripts/worker.ts",
  "bot/src/index.ts",
];
const missingFiles = requiredFiles.filter((file) => !existsSync(path.join(process.cwd(), file)));
if (missingFiles.length > 0) {
  error("deployment folder", `missing files: ${missingFiles.join(", ")}. Run \`npm run deploy:prepare\` and copy the whole deploy/ folder.`);
} else {
  ok("deployment folder");
}

// --- Database (PostgreSQL) ----------------------------------------------------
const databaseUrl = value("DATABASE_URL");
if (databaseUrl === "" || isPlaceholder(databaseUrl)) {
  error("DATABASE_URL", "is required (a postgresql:// URL; not the .env.example placeholder).");
} else if (!/^postgres(?:ql)?:\/\//.test(databaseUrl)) {
  error("DATABASE_URL", "must be a postgresql:// URL. SQLite/file: URLs are no longer supported.");
} else {
  ok("DATABASE_URL");
}

const directUrl = value("DIRECT_URL");
if (directUrl !== "") {
  if (isPlaceholder(directUrl) || !/^postgres(?:ql)?:\/\//.test(directUrl)) {
    error("DIRECT_URL", "must be a real postgresql:// URL (used by Prisma migrations/seed).");
  } else {
    ok("DIRECT_URL");
  }
}

const postgresPassword = value("POSTGRES_PASSWORD");
if (
  postgresPassword === "" ||
  isPlaceholder(postgresPassword) ||
  postgresPassword === "savora"
) {
  error(
    "POSTGRES_PASSWORD",
    "is missing, the default, or a placeholder. Set a strong URL-safe password (A-Z a-z 0-9 - _ .).",
  );
} else if (!/^[A-Za-z0-9._-]+$/.test(postgresPassword)) {
  error(
    "POSTGRES_PASSWORD",
    "must be URL-safe (A-Z a-z 0-9 - _ .) because Compose embeds it in DATABASE_URL.",
  );
} else {
  ok("POSTGRES_PASSWORD");
}

const postgresPort = value("POSTGRES_PORT");
if (postgresPort !== "") {
  const port = Number(postgresPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    error("POSTGRES_PORT", "must be an integer between 1 and 65535.");
  }
}

// --- App / auth ---------------------------------------------------------------
const appBaseUrl = value("APP_BASE_URL");
if (appBaseUrl === "") {
  error("APP_BASE_URL", "is required (the public URL used in bot messages and links).");
} else {
  let parsed = null;
  try {
    parsed = new URL(appBaseUrl);
  } catch {
    parsed = null;
  }
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    error("APP_BASE_URL", "must be a valid http:// or https:// URL.");
  } else if (parsed.protocol === "http:" && /^(localhost|127\.|\[::1\]$)/.test(parsed.hostname)) {
    warn(
      "APP_BASE_URL",
      "points at localhost; recipe links sent by Savi will not open on a phone. Use the public (HTTPS) URL.",
    );
  } else if (parsed.protocol === "http:") {
    warn(
      "APP_BASE_URL",
      "uses http://. Production session cookies are Secure; put HTTPS (Caddy / named tunnel) in front, then switch this to https://.",
    );
  } else if (appBaseUrl.endsWith("/")) {
    warn("APP_BASE_URL", "has a trailing slash; use the URL without it.");
  } else {
    ok("APP_BASE_URL");
  }
}

const appPort = value("APP_PORT");
if (appPort !== "") {
  const port = Number(appPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    error("APP_PORT", "must be an integer between 1 and 65535.");
  } else if (port !== 3000) {
    warn(
      "APP_PORT",
      `publishes the site on ${port}; use that port in the health check and in the Caddy reverse_proxy.`,
    );
  }
}

const signupEnabled = (value("SIGNUP_ENABLED") || "true").trim().toLowerCase();
if (["false", "0", "no", "off"].includes(signupEnabled)) {
  ok("SIGNUP_ENABLED");
} else {
  warn(
    "SIGNUP_ENABLED",
    "is not disabled; anyone who can reach the site can register at /signup. Set SIGNUP_ENABLED=false for a personal/private deployment.",
  );
}

const authSecret = value("AUTH_SECRET");
if (isPlaceholder(authSecret)) {
  error("AUTH_SECRET", "is missing or still a placeholder. Generate one: openssl rand -base64 32");
} else if (authSecret.length < 32) {
  error("AUTH_SECRET", "must be at least 32 characters. Rotating it signs everyone out.");
} else {
  ok("AUTH_SECRET");
}

// --- First-run admin (seed) ---------------------------------------------------
const seedUsername = value("SEED_USERNAME");
if (seedUsername === "") error("SEED_USERNAME", "is required for the first admin account.");
else ok("SEED_USERNAME");

const seedEmail = value("SEED_EMAIL");
if (seedEmail === "") {
  error("SEED_EMAIL", "is required: it is the sign-in identifier for the first admin.");
} else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(seedEmail)) {
  error("SEED_EMAIL", "must be a valid email address.");
} else ok("SEED_EMAIL");

const seedPassword = value("SEED_PASSWORD");
if (seedPassword === "") {
  error("SEED_PASSWORD", "is required for the first admin account. Choose a real password.");
} else if (seedPassword.length < 8) {
  error("SEED_PASSWORD", "must be at least 8 characters.");
} else if (isPlaceholder(seedPassword)) {
  error("SEED_PASSWORD", "is still a placeholder. Choose a real password.");
} else ok("SEED_PASSWORD");

if (value("SEED_DISPLAY_NAME") === "") {
  warn("SEED_DISPLAY_NAME", "is not set; the admin display name falls back to the username.");
}

// --- Savi (Telegram bot) ------------------------------------------------------
const botToken = value("TELEGRAM_BOT_TOKEN");
if (isPlaceholder(botToken)) {
  error("TELEGRAM_BOT_TOKEN", "is missing or still a placeholder. Get one from @BotFather.");
} else if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(botToken)) {
  warn("TELEGRAM_BOT_TOKEN", "does not look like a BotFather token (<id>:<secret>); double-check it.");
} else ok("TELEGRAM_BOT_TOKEN");

const botUsername = value("TELEGRAM_BOT_USERNAME").replace(/^@/, "");
if (botUsername === "") {
  error("TELEGRAM_BOT_USERNAME", "is required for the connect button on /settings/telegram.");
} else if (!/^[A-Za-z0-9_]{1,32}$/.test(botUsername)) {
  error("TELEGRAM_BOT_USERNAME", "must be 1-32 characters of A-Z, a-z, 0-9, or _ (without @).");
} else ok("TELEGRAM_BOT_USERNAME");

const botTransport = (value("BOT_TRANSPORT") || "polling").toLowerCase();
if (botTransport !== "polling" && botTransport !== "webhook") {
  error("BOT_TRANSPORT", 'must be "polling" or "webhook".');
} else if (botTransport === "webhook") {
  if (value("TELEGRAM_WEBHOOK_URL") === "" || value("TELEGRAM_WEBHOOK_SECRET") === "") {
    error(
      "BOT_TRANSPORT",
      "=webhook requires TELEGRAM_WEBHOOK_URL and TELEGRAM_WEBHOOK_SECRET, and Compose must publish/proxy the bot port.",
    );
  } else {
    warn(
      "BOT_TRANSPORT",
      "=webhook needs a public HTTPS route to the bot container; the default polling mode needs none.",
    );
  }
} else {
  ok("BOT_TRANSPORT");
}

const botApiToken = value("BOT_API_TOKEN");
if (botApiToken === "") {
  warn("BOT_API_TOKEN", "is empty; the /api/bots/* API is disabled (fine if no external bots).");
} else if (isPlaceholder(botApiToken)) {
  warn("BOT_API_TOKEN", "is a placeholder and stays disabled. Set a real token if external bots need it.");
} else if (botApiToken.length < 24) {
  warn("BOT_API_TOKEN", "is shorter than the recommended 24 characters.");
} else ok("BOT_API_TOKEN");

// MCP is configured per user in Settings → Muse (MCP). The env token is an optional single-user
// fallback; warn only when it is partially or invalidly configured.
const mcpToken = value("MCP_TOKEN");
const mcpUserId = value("MCP_USER_ID");
if (mcpToken === "" && mcpUserId === "") {
  // Per-user tokens are managed in the app; nothing to check here.
} else if (mcpToken === "" || isPlaceholder(mcpToken)) {
  warn(
    "MCP_TOKEN",
    "is empty/invalid while MCP_USER_ID is set; the optional env fallback is inactive. Users can still create personal tokens in Settings → Muse (MCP).",
  );
} else if (mcpToken.length < 24) {
  warn("MCP_TOKEN", "is shorter than the recommended 24 characters.");
} else if (mcpUserId === "" || isPlaceholderText(mcpUserId)) {
  warn(
    "MCP_USER_ID",
    "is missing/placeholder while MCP_TOKEN is set; the optional env fallback is inactive. Users can still create personal tokens in Settings → Muse (MCP).",
  );
} else {
  ok("MCP_TOKEN");
  ok("MCP_USER_ID");
}

const mcpOAuthKey = value("MCP_OAUTH_SIGNING_KEY");
if (mcpOAuthKey === "" || isPlaceholder(mcpOAuthKey)) {
  warn(
    "MCP_OAUTH_SIGNING_KEY",
    "is empty/a placeholder; OAuth sign-in for Meta Muse is disabled (personal MCP tokens still work). Generate an RSA key with: openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048.",
  );
} else if (!mcpOAuthKey.includes("PRIVATE KEY")) {
  warn(
    "MCP_OAUTH_SIGNING_KEY",
    "does not look like a PEM private key; OAuth sign-in for Meta Muse will fail.",
  );
} else {
  ok("MCP_OAUTH_SIGNING_KEY");
}

// --- RabbitMQ (Compose broker; loopback only by default) ----------------------
const rabbitUser = value("RABBITMQ_DEFAULT_USER");
const rabbitPass = value("RABBITMQ_DEFAULT_PASS");
if (rabbitUser === "") warn("RABBITMQ_DEFAULT_USER", "is not set; Compose falls back to 'recipe'.");
if (rabbitPass === "" || isPlaceholder(rabbitPass) || rabbitPass === "recipe") {
  error(
    "RABBITMQ_DEFAULT_PASS",
    "is missing, the default, or a placeholder. Set a strong URL-safe password (A-Z a-z 0-9 - _ .).",
  );
} else if (!/^[A-Za-z0-9._-]+$/.test(rabbitPass)) {
  error(
    "RABBITMQ_DEFAULT_PASS",
    "must be URL-safe (A-Z a-z 0-9 - _ .) because Compose embeds it in RABBITMQ_URL.",
  );
} else ok("RABBITMQ_DEFAULT_PASS");

const rabbitUrl = value("RABBITMQ_URL");
if (rabbitUrl !== "" && !/^amqps?:\/\//.test(rabbitUrl)) {
  error("RABBITMQ_URL", "must start with amqp:// or amqps://.");
}

// --- Optional AI --------------------------------------------------------------
const deepseekKey = value("DEEPSEEK_API_KEY");
if (deepseekKey === "" || isPlaceholder(deepseekKey)) {
  warn("DEEPSEEK_API_KEY", "is empty/a placeholder; the optional DeepSeek fallback is disabled.");
} else {
  ok("DEEPSEEK_API_KEY");
}

// --- Report -------------------------------------------------------------------
console.log(`\nSavora deployment preflight (${envSource})`);
console.log(`  passed:   ${passed.length}`);
console.log(`  warnings: ${warnings.length}`);
console.log(`  errors:   ${errors.length}\n`);

for (const item of warnings) console.log(`  WARN  ${item}`);
for (const item of errors) console.log(`  ERROR ${item}`);

if (errors.length > 0) {
  console.log("\nNot ready to deploy: fix the errors above, then run the check again.");
  process.exit(1);
}
if (warnings.length > 0) {
  console.log("\nReady to deploy, with warnings above.");
} else {
  console.log("\nReady to deploy.");
}
process.exit(0);
