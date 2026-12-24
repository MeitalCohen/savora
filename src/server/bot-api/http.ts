import { NextResponse } from "next/server";

import { authenticateBotHeaders } from "./auth";
import { botUserActive, botUserExists } from "./service";

/** Response body shape shared by the bot API: `{ error: { code, message }, ...extra }`. */
export function apiError(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): NextResponse {
  return NextResponse.json(
    { error: { code, message }, ...extra },
    { status, headers: { "cache-control": "no-store" } },
  );
}

export function botAuthErrorResponse(request: Request): NextResponse | null {
  const result = authenticateBotHeaders(request.headers);
  if (result.ok) return null;

  const status = result.code === "BOT_API_NOT_CONFIGURED" ? 503 : 401;
  return apiError(status, result.code, result.message);
}

export async function readJsonBody(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: NextResponse }> {
  try {
    const value: unknown = await request.json();
    return { ok: true, value };
  } catch {
    return {
      ok: false,
      response: apiError(400, "INVALID_REQUEST", "Request body must be valid JSON."),
    };
  }
}

/** Like `readJsonBody`, but an empty body is treated as `{}` (handy for action endpoints). */
export async function readOptionalJsonBody(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: NextResponse }> {
  const text = await request.text();
  if (text.trim() === "") return { ok: true, value: {} };
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    return {
      ok: false,
      response: apiError(400, "INVALID_REQUEST", "Request body must be valid JSON."),
    };
  }
}

/** Reads the owner id from the query string, falling back to the JSON body. */
export function readUserId(request: Request, body?: unknown): string | undefined {
  const query = new URL(request.url).searchParams;
  const fromQuery = (query.get("userId") ?? query.get("user_id") ?? "").trim();
  if (fromQuery !== "") return fromQuery;

  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    const value = record.userId ?? record.user_id;
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return undefined;
}

export type BotOwnerResolution =
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse };

/**
 * Enforces the owner scope shared by every bot endpoint: the caller must name an existing,
 * enabled Savora user. Omitting it is a 400, never a global lookup.
 */
export async function requireBotOwner(userId: string | undefined): Promise<BotOwnerResolution> {
  if (!userId) {
    return {
      ok: false,
      response: apiError(400, "INVALID_REQUEST", "userId is required."),
    };
  }
  if (!(await botUserExists(userId))) {
    return {
      ok: false,
      response: apiError(404, "USER_NOT_FOUND", "No user with this id."),
    };
  }
  if (!(await botUserActive(userId))) {
    return {
      ok: false,
      response: apiError(403, "ACCOUNT_DISABLED", "This account is disabled."),
    };
  }
  return { ok: true, userId };
}

/** Public base URL of the site, used for recipe links. Falls back to the request origin. */
export function appBaseUrl(request?: Request): string {
  const configured = (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured !== "") return configured;
  if (request) {
    try {
      return new URL(request.url).origin;
    } catch {
      // fall through
    }
  }
  return "";
}
