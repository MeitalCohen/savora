import { timingSafeEqual } from "node:crypto";

import { isPlaceholderSecret, isPlaceholderValue } from "@/server/auth/secret";

import { MCP_TOKEN_PREFIX, resolveMcpTokenUser } from "./tokens";

/**
 * Non-OAuth authentication for the Savora MCP endpoint.
 *
 * OAuth 2.1 sign-in with the Savora username/password is handled by `mcp-auth-server` in
 * `./oauth`. This module covers the remaining bearer paths:
 *
 * 1. A personal `McpToken` created in `/settings/mcp`, sent as `Authorization: Bearer <token>`.
 *    The token's hash identifies its owner, so every MCP tool call is scoped to that user without
 *    a `userId` argument.
 * 2. An optional single server-side `MCP_TOKEN` + `MCP_USER_ID` pair for a one-user deployment or
 *    break-glass access. Database tokens take precedence.
 */

export const MCP_TOKEN_ENV = "MCP_TOKEN";
export const MCP_USER_ID_ENV = "MCP_USER_ID";
export const MCP_TOKEN_MIN_LENGTH = 24;

export type McpAuthFailureCode = "UNAUTHORIZED";
export type McpAuthSource = "token" | "env";

export type McpAuthResult =
  | { ok: true; token: string; userId: string; source: McpAuthSource }
  | { ok: false; code: McpAuthFailureCode; message: string };

export type McpAuthDeps = {
  env?: Record<string, string | undefined>;
  /** Injectable for tests; production looks the hash up in `McpToken`. */
  resolveUserToken?: (token: string) => Promise<{ userId: string } | null>;
};

/** Reads `Authorization: Bearer <token>`. MCP does not use the bot API's `X-Bot-Token` header. */
export function readMcpBearerToken(headers: Headers): string | null {
  const authorization = headers.get("authorization");
  if (!authorization) return null;
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token === "" ? null : token;
}

export function readMcpUserId(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const value = (env[MCP_USER_ID_ENV] ?? "").trim();
  return value === "" ? null : value;
}

/**
 * Verifies the optional single-user environment fallback.
 *
 * Returns null unless both `MCP_TOKEN` and `MCP_USER_ID` are real values and the bearer token
 * matches. A partially configured or placeholder fallback is simply inactive — never accepted.
 */
export function authenticateEnvMcpToken(
  provided: string,
  env: Record<string, string | undefined> = process.env,
): { userId: string } | null {
  const configured = (env[MCP_TOKEN_ENV] ?? "").trim();
  if (configured.length < MCP_TOKEN_MIN_LENGTH || isPlaceholderSecret(configured)) return null;

  const userId = readMcpUserId(env);
  if (userId === null || isPlaceholderValue(userId)) return null;

  const expectedBuffer = Buffer.from(configured, "utf8");
  const providedBuffer = Buffer.from(provided, "utf8");
  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    return null;
  }

  return { userId };
}

/**
 * Resolves the Savora user for a non-OAuth MCP token.
 *
 * 1. A personal token (`savora_mcp_...`) is looked up by hash, returning its owner.
 * 2. Otherwise the optional `MCP_TOKEN` + `MCP_USER_ID` fallback is tried.
 */
export async function authenticateMcpRequest(
  headers: Headers,
  deps: McpAuthDeps = {},
): Promise<McpAuthResult> {
  const provided = readMcpBearerToken(headers);
  if (provided === null) {
    return { ok: false, code: "UNAUTHORIZED", message: "Missing MCP bearer token." };
  }

  if (provided.startsWith(MCP_TOKEN_PREFIX)) {
    const resolveUserToken = deps.resolveUserToken ?? resolveMcpTokenUser;
    const tokenUser = await resolveUserToken(provided);
    if (tokenUser) {
      return { ok: true, token: provided, userId: tokenUser.userId, source: "token" };
    }
  }

  const envUser = authenticateEnvMcpToken(provided, deps.env ?? process.env);
  if (envUser) {
    return { ok: true, token: provided, userId: envUser.userId, source: "env" };
  }

  return { ok: false, code: "UNAUTHORIZED", message: "Invalid or revoked MCP token." };
}
