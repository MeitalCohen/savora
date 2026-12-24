export type BotLocale = "he" | "en";
export type BotTransport = "polling" | "webhook";

export type BotConfig = {
  /**
   * How the bot receives updates. `polling` (default) calls Telegram getUpdates and needs no
   * public URL. `webhook` runs the standalone HTTP server and registers TELEGRAM_WEBHOOK_URL.
   */
  transport: BotTransport;
  /** Telegram Bot API token from BotFather. Never logged. */
  token: string;
  /** Public HTTPS URL Telegram should POST updates to (webhook mode only). */
  webhookUrl: string;
  /** Secret sent by Telegram in `X-Telegram-Bot-Api-Secret-Token` (webhook mode only). */
  webhookSecret: string;
  /** Local path the HTTP server accepts webhook POSTs on (webhook mode only). */
  webhookPath: string;
  host: string;
  port: number;
  locale: BotLocale;
  /**
   * Bot username without `@`, used to ignore `/command@OtherBot` in groups. When empty,
   * addressed commands fail closed (unaddressed commands still work).
   */
  botUsername?: string;
  /** Public base URL of the recipe site, used in links sent back to the user. */
  appBaseUrl: string;
  reconcileIntervalMs: number;
  maxNotifyAttempts: number;
};

/**
 * Channel-neutral settings shared by every channel (Telegram, a future WhatsApp adapter, ...).
 * Core routing, commands, rendering, linking, and the notification queue depend only on this,
 * never on a channel's transport or credentials.
 */
export type BotSettings = Pick<
  BotConfig,
  "locale" | "botUsername" | "appBaseUrl" | "reconcileIntervalMs" | "maxNotifyAttempts"
>;

export type ConfigLoadResult =
  | { ok: true; config: BotConfig }
  | { ok: false; errors: string[] };

export const DEFAULT_TRANSPORT: BotTransport = "polling";
export const DEFAULT_WEBHOOK_PATH = "/webhook";
export const DEFAULT_BOT_PORT = 8081;
export const DEFAULT_RECONCILE_INTERVAL_MS = 3_000;
export const DEFAULT_MAX_NOTIFY_ATTEMPTS = 5;
export const TELEGRAM_WEBHOOK_SECRET_HEADER = "x-telegram-bot-api-secret-token";

/**
 * Reads and validates the bot's environment. Accepts an env object rather than reading
 * `process.env` directly so tests can exercise the validation without mutating globals.
 *
 * Polling is the default transport: it needs only the bot token and APP_BASE_URL. The webhook
 * variables are required only when BOT_TRANSPORT=webhook, so switching transports later does not
 * force a public endpoint on a local/LAN deployment.
 */
export function readBotConfig(env: NodeJS.ProcessEnv = process.env): ConfigLoadResult {
  const errors: string[] = [];

  const transportRaw = (env.BOT_TRANSPORT ?? DEFAULT_TRANSPORT).trim().toLowerCase();
  const transport: BotTransport | null =
    transportRaw === "polling" || transportRaw === "webhook" ? transportRaw : null;
  if (!transport) {
    errors.push('BOT_TRANSPORT must be "polling" or "webhook".');
  }

  const token = required(env, "TELEGRAM_BOT_TOKEN", errors);
  const appBaseUrl = required(env, "APP_BASE_URL", errors);

  const webhookUrl = (env.TELEGRAM_WEBHOOK_URL ?? "").trim();
  const webhookSecret = (env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  const webhookPath = (env.BOT_WEBHOOK_PATH ?? DEFAULT_WEBHOOK_PATH).trim();

  if (transport === "webhook") {
    if (webhookUrl === "") {
      errors.push("TELEGRAM_WEBHOOK_URL is required when BOT_TRANSPORT=webhook.");
    } else {
      const parsed = parseUrl(webhookUrl);
      if (!parsed) {
        errors.push("TELEGRAM_WEBHOOK_URL must be a valid https:// URL.");
      } else if (parsed.protocol !== "https:") {
        errors.push("TELEGRAM_WEBHOOK_URL must use https:// (Telegram requires TLS).");
      }
    }

    if (webhookSecret === "") {
      errors.push("TELEGRAM_WEBHOOK_SECRET is required when BOT_TRANSPORT=webhook.");
    } else if (!/^[A-Za-z0-9_-]{16,256}$/.test(webhookSecret)) {
      errors.push(
        'TELEGRAM_WEBHOOK_SECRET must be 16-256 characters of A-Z, a-z, 0-9, "_" or "-".',
      );
    }

    if (
      !webhookPath.startsWith("/") ||
      webhookPath.includes("?") ||
      webhookPath.includes("#")
    ) {
      errors.push("BOT_WEBHOOK_PATH must be a path starting with / (no query or fragment).");
    }
  }

  if (appBaseUrl !== "") {
    const parsed = parseUrl(appBaseUrl);
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      errors.push("APP_BASE_URL must be a valid http:// or https:// URL.");
    }
  }

  const locale = (env.BOT_LOCALE ?? "he").trim().toLowerCase();
  if (locale !== "he" && locale !== "en") {
    errors.push('BOT_LOCALE must be "he" or "en".');
  }

  const botUsername = (env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@/, "");
  if (botUsername !== "" && !/^[A-Za-z0-9_]{1,32}$/.test(botUsername)) {
    errors.push(
      'TELEGRAM_BOT_USERNAME must be 1-32 characters of A-Z, a-z, 0-9, or "_" (with or without @).',
    );
  }

  const host = (env.BOT_HOST ?? "127.0.0.1").trim();
  if (host === "") errors.push("BOT_HOST must not be empty.");

  const port = positiveInt(env.BOT_PORT ?? String(DEFAULT_BOT_PORT));
  if (port === null) errors.push("BOT_PORT must be an integer between 1 and 65535.");

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    config: {
      transport: transport as BotTransport,
      token,
      webhookUrl,
      webhookSecret,
      webhookPath,
      host,
      port: port as number,
      locale: locale as BotLocale,
      botUsername: botUsername.toLowerCase(),
      appBaseUrl: appBaseUrl.replace(/\/+$/, ""),
      reconcileIntervalMs: positiveIntOr(
        env.BOT_RECONCILE_INTERVAL_MS,
        DEFAULT_RECONCILE_INTERVAL_MS,
      ),
      maxNotifyAttempts: positiveIntOr(
        env.BOT_NOTIFY_MAX_ATTEMPTS,
        DEFAULT_MAX_NOTIFY_ATTEMPTS,
      ),
    },
  };
}

function required(env: NodeJS.ProcessEnv, name: string, errors: string[]): string {
  const value = (env[name] ?? "").trim();
  if (value === "") errors.push(`${name} is required.`);
  return value;
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function positiveInt(raw: string | undefined): number | null {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65_535) return null;
  return value;
}

function positiveIntOr(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
