import { createHash, randomBytes } from "node:crypto";

import { prisma } from "@/server/db";

/**
 * Personal MCP tokens.
 *
 * A user creates a token from `/settings/mcp`; the plaintext is returned once and only its
 * SHA-256 hash is stored. The token identifies the user on every MCP request, so one Savora
 * instance can serve many accounts without a shared server-wide identity.
 */

export const MCP_TOKEN_PREFIX = "savora_mcp_";
const TOKEN_BYTES = 32;
const DISPLAY_PREFIX_LENGTH = MCP_TOKEN_PREFIX.length + 8;
/** Avoid a database write on every tool call; the settings page only needs rough recency. */
const LAST_USED_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

export function hashMcpToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateMcpToken(): {
  token: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const token = `${MCP_TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString("base64url")}`;
  return {
    token,
    tokenHash: hashMcpToken(token),
    tokenPrefix: token.slice(0, DISPLAY_PREFIX_LENGTH),
  };
}

export type McpTokenRow = {
  id: string;
  label: string;
  tokenPrefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
};

export type CreatedMcpToken = McpTokenRow & { token: string };

/** Active tokens for one owner, for the settings page. Never returns a hash or plaintext token. */
export async function listActiveMcpTokens(ownerId: string): Promise<McpTokenRow[]> {
  return prisma.mcpToken.findMany({
    where: { ownerId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      label: true,
      tokenPrefix: true,
      createdAt: true,
      lastUsedAt: true,
    },
  });
}

export async function createMcpToken(ownerId: string, label: string): Promise<CreatedMcpToken> {
  const { token, tokenHash, tokenPrefix } = generateMcpToken();
  const row = await prisma.mcpToken.create({
    data: { ownerId, label, tokenHash, tokenPrefix },
    select: { id: true, label: true, tokenPrefix: true, createdAt: true, lastUsedAt: true },
  });
  return { ...row, token };
}

export type RevokeMcpTokenResult = {
  id: string;
  label: string;
  tokenPrefix: string;
  revokedNow: boolean;
};

/** Owner-scoped revoke. Returns null when the id does not belong to this owner. */
export async function revokeMcpToken(
  ownerId: string,
  tokenId: string,
): Promise<RevokeMcpTokenResult | null> {
  const existing = await prisma.mcpToken.findFirst({
    where: { id: tokenId, ownerId },
    select: { id: true, label: true, tokenPrefix: true, revokedAt: true },
  });
  if (!existing) return null;

  const result = {
    id: existing.id,
    label: existing.label,
    tokenPrefix: existing.tokenPrefix,
  };
  if (existing.revokedAt !== null) return { ...result, revokedNow: false };

  await prisma.mcpToken.update({
    where: { id: existing.id },
    data: { revokedAt: new Date() },
  });
  return { ...result, revokedNow: true };
}

export type AdminRevokeMcpTokenResult = RevokeMcpTokenResult & { ownerId: string };

/**
 * Admin-only revoke by token id (no owner scope). The caller must be an admin; the returned
 * `ownerId` tells the admin UI which account page to return to.
 */
export async function revokeMcpTokenAsAdmin(
  tokenId: string,
): Promise<AdminRevokeMcpTokenResult | null> {
  const existing = await prisma.mcpToken.findUnique({
    where: { id: tokenId },
    select: { id: true, ownerId: true, label: true, tokenPrefix: true, revokedAt: true },
  });
  if (!existing) return null;

  const result = {
    id: existing.id,
    ownerId: existing.ownerId,
    label: existing.label,
    tokenPrefix: existing.tokenPrefix,
  };
  if (existing.revokedAt !== null) return { ...result, revokedNow: false };

  await prisma.mcpToken.update({
    where: { id: existing.id },
    data: { revokedAt: new Date() },
  });
  return { ...result, revokedNow: true };
}

/**
 * Resolves a bearer token to its owner. Revoked tokens return null; the caller still checks that
 * the owner exists and is enabled so a disabled account is rejected with a clear 403.
 */
export async function resolveMcpTokenUser(
  token: string,
): Promise<{ userId: string; tokenId: string } | null> {
  const row = await prisma.mcpToken.findUnique({
    where: { tokenHash: hashMcpToken(token) },
    select: { id: true, ownerId: true, revokedAt: true, lastUsedAt: true },
  });
  if (!row || row.revokedAt !== null) return null;

  const now = Date.now();
  if (
    row.lastUsedAt === null ||
    now - row.lastUsedAt.getTime() > LAST_USED_UPDATE_INTERVAL_MS
  ) {
    try {
      await prisma.mcpToken.update({
        where: { id: row.id },
        data: { lastUsedAt: new Date(now) },
      });
    } catch (error) {
      // Recency is informational; an auth request must not fail because this write did.
      console.error("[mcp] could not update token lastUsedAt", error);
    }
  }

  return { userId: row.ownerId, tokenId: row.id };
}
