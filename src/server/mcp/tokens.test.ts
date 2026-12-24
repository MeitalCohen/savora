import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  createMcpToken,
  generateMcpToken,
  hashMcpToken,
  listActiveMcpTokens,
  MCP_TOKEN_PREFIX,
  resolveMcpTokenUser,
  revokeMcpToken,
  revokeMcpTokenAsAdmin,
} from "./tokens";

async function resetDatabase(): Promise<void> {
  await prisma.botImportEvent.deleteMany();
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.issueReportMessage.deleteMany();
  await prisma.issueReport.deleteMany();
  await prisma.shoppingListItem.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.conversationCandidate.deleteMany();
  await prisma.conversationImport.deleteMany();
  await prisma.aiUsageEvent.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.categoryShare.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.mcpToken.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@example.com`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("generateMcpToken", () => {
  it("creates a prefixed, hashed, non-repeating token", () => {
    const first = generateMcpToken();
    const second = generateMcpToken();

    expect(first.token.startsWith(MCP_TOKEN_PREFIX)).toBe(true);
    expect(first.token.length).toBeGreaterThan(40);
    expect(first.tokenPrefix).toBe(first.token.slice(0, MCP_TOKEN_PREFIX.length + 8));
    expect(first.tokenHash).toBe(hashMcpToken(first.token));
    expect(first.tokenHash).not.toContain(first.token);
    expect(first.token).not.toBe(second.token);
  });
});

describe("McpToken persistence", () => {
  it("stores only the hash and lists the active token by its display prefix", async () => {
    const userId = await createUser("meital");
    const created = await createMcpToken(userId, "Muse in WhatsApp");

    const row = await prisma.mcpToken.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.tokenHash).toBe(hashMcpToken(created.token));
    expect(row.tokenHash).not.toBe(created.token);
    expect(row.label).toBe("Muse in WhatsApp");
    expect(row.revokedAt).toBeNull();

    const active = await listActiveMcpTokens(userId);
    expect(active).toEqual([
      {
        id: created.id,
        label: "Muse in WhatsApp",
        tokenPrefix: created.tokenPrefix,
        createdAt: expect.any(Date),
        lastUsedAt: null,
      },
    ]);
    expect(JSON.stringify(active)).not.toContain(created.token);
  });

  it("resolves active tokens to their owner and records last use", async () => {
    const firstUser = await createUser("meital");
    const secondUser = await createUser("dana");
    const first = await createMcpToken(firstUser, "First");
    const second = await createMcpToken(secondUser, "Second");

    expect(await resolveMcpTokenUser(first.token)).toEqual({
      userId: firstUser,
      tokenId: first.id,
    });
    expect(await resolveMcpTokenUser(second.token)).toEqual({
      userId: secondUser,
      tokenId: second.id,
    });
    expect(await resolveMcpTokenUser("savora_mcp_unknown-token")).toBeNull();

    const row = await prisma.mcpToken.findUniqueOrThrow({ where: { id: first.id } });
    expect(row.lastUsedAt).not.toBeNull();
  });

  it("revokes only the owner's token and stops resolving it", async () => {
    const userId = await createUser("meital");
    const otherUserId = await createUser("dana");
    const created = await createMcpToken(userId, "Muse");

    expect(await revokeMcpToken(otherUserId, created.id)).toBeNull();
    expect(await resolveMcpTokenUser(created.token)).not.toBeNull();

    const revoked = await revokeMcpToken(userId, created.id);
    expect(revoked).toMatchObject({ id: created.id, revokedNow: true });
    expect(await resolveMcpTokenUser(created.token)).toBeNull();
    expect(await listActiveMcpTokens(userId)).toEqual([]);

    const again = await revokeMcpToken(userId, created.id);
    expect(again).toMatchObject({ id: created.id, revokedNow: false });
  });

  it("lets an admin revoke any user's token by id", async () => {
    const userId = await createUser("meital");
    const created = await createMcpToken(userId, "Muse");

    expect(await revokeMcpTokenAsAdmin("missing-token")).toBeNull();

    const revoked = await revokeMcpTokenAsAdmin(created.id);
    expect(revoked).toMatchObject({
      id: created.id,
      ownerId: userId,
      revokedNow: true,
    });
    expect(await resolveMcpTokenUser(created.token)).toBeNull();

    const again = await revokeMcpTokenAsAdmin(created.id);
    expect(again).toMatchObject({ id: created.id, ownerId: userId, revokedNow: false });
  });
});
