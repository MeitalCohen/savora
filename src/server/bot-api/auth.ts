import { timingSafeEqual } from "node:crypto";

import { isPlaceholderSecret } from "@/server/auth/secret";

/**
 * Bot API authentication.
 *
 * Bots authenticate with a shared Bearer token (`BOT_API_TOKEN`). The token is a server-to-server
 * secret configured in the environment; it is never stored in the database and is compared in
 * constant time. If the token is not configured the bot API answers 503 rather than falling open.
 */

export const BOT_API_TOKEN_ENV = "BOT_API_TOKEN";
export const BOT_API_TOKEN_MIN_LENGTH = 24;

export type BotAuthFailureCode = "BOT_API_NOT_CONFIGURED" | "UNAUTHORIZED";

export type BotAuthResult =
  | { ok: true }
  | { ok: false; code: BotAuthFailureCode; message: string };

export function readBotToken(headers: Headers): string | null {
  const authorization = headers.get("authorization");
  if (authorization) {
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim() !== "") return match[1].trim();
  }

  const headerToken = headers.get("x-bot-token")?.trim();
  return headerToken ? headerToken : null;
}

export function authenticateBotHeaders(headers: Headers): BotAuthResult {
  const configured = (process.env[BOT_API_TOKEN_ENV] ?? "").trim();
  if (configured.length < BOT_API_TOKEN_MIN_LENGTH || isPlaceholderSecret(configured)) {
    return {
      ok: false,
      code: "BOT_API_NOT_CONFIGURED",
      message: `${BOT_API_TOKEN_ENV} is not configured with a real random token (minimum ${BOT_API_TOKEN_MIN_LENGTH} characters; the .env.example placeholder is rejected).`,
    };
  }

  const provided = readBotToken(headers);
  if (provided === null) {
    return { ok: false, code: "UNAUTHORIZED", message: "Missing bot API token." };
  }

  const expectedBuffer = Buffer.from(configured, "utf8");
  const providedBuffer = Buffer.from(provided, "utf8");
  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    return { ok: false, code: "UNAUTHORIZED", message: "Invalid bot API token." };
  }

  return { ok: true };
}
