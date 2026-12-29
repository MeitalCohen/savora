import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { deleteOwnAccount } from "./account";

async function createUser(username: string, options: { isAdmin?: boolean } = {}): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@test.invalid`,
      displayName: username,
      passwordHash: "scrypt$test",
      isAdmin: options.isAdmin ?? false,
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await prisma.issueReportMessage.deleteMany();
  await prisma.issueReport.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

describe("deleteOwnAccount", () => {
  it("removes owned content, detaches surviving history, and makes the account inactive", async () => {
    const targetId = await createUser("leaving");
    const friendId = await createUser("friend");

    const targetCategory = await prisma.recipeCategory.create({
      data: { ownerId: targetId, name: "שלי" },
      select: { id: true },
    });
    const friendCategory = await prisma.recipeCategory.create({
      data: { ownerId: friendId, name: "אצל החבר" },
      select: { id: true },
    });
    await prisma.categoryShare.createMany({
      data: [
        { categoryId: targetCategory.id, userId: friendId, includeSubfolders: true },
        { categoryId: friendCategory.id, userId: targetId, includeSubfolders: true },
      ],
    });

    const targetRecipe = await prisma.recipe.create({
      data: { ownerId: targetId, title: "המתכון שנמחק", categoryId: targetCategory.id },
      select: { id: true },
    });
    const friendRecipe = await prisma.recipe.create({
      data: { ownerId: friendId, title: "מתכון של חבר", categoryId: targetCategory.id },
      select: { id: true },
    });
    await prisma.ingredient.create({
      data: { recipeId: targetRecipe.id, position: 0, name: "קמח" },
    });
    await prisma.instructionStep.create({
      data: { recipeId: targetRecipe.id, position: 0, text: "לערבב" },
    });
    await prisma.recipeSource.create({
      data: {
        recipeId: targetRecipe.id,
        platform: "website",
        sourceUrl: "https://example.com/recipe",
        sourceType: "RECIPE_WEBPAGE",
        accessStatus: "SUCCESS",
      },
    });
    await prisma.cookingAttempt.create({
      data: { recipeId: targetRecipe.id, ownerId: targetId, outcome: "SUCCESSFUL" },
    });

    const list = await prisma.shoppingList.create({
      data: { ownerId: targetId, name: "הקניות שלי" },
      select: { id: true },
    });
    await prisma.shoppingListItem.create({
      data: { ownerId: targetId, listId: list.id, position: 0, name: "חלב" },
    });

    await prisma.importJob.create({
      data: { ownerId: targetId, submittedUrl: "https://example.com/import", inputChannel: "WEBSITE" },
    });
    await prisma.conversationImport.create({
      data: { ownerId: targetId, inputKind: "PASTE" },
    });
    await prisma.aiUsageEvent.create({
      data: { ownerId: targetId, kind: "proposals", provider: "deepseek", model: "deepseek-chat" },
    });
    await prisma.botChat.create({
      data: { ownerId: targetId, channel: "telegram", externalChatId: "chat-1" },
    });
    await prisma.botLinkCode.create({
      data: {
        ownerId: targetId,
        channel: "telegram",
        code: "link-code-1",
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await prisma.mcpToken.create({
      data: {
        ownerId: targetId,
        tokenHash: "mcp-token-hash",
        tokenPrefix: "savora_mcp_ab",
        label: "test",
      },
    });
    await prisma.passwordResetToken.create({
      data: {
        userId: targetId,
        tokenHash: "reset-token-hash",
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await prisma.inviteToken.create({
      data: {
        createdById: targetId,
        tokenHash: "invite-created-by-target",
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const friendInvite = await prisma.inviteToken.create({
      data: {
        createdById: friendId,
        usedById: targetId,
        tokenHash: "invite-used-by-target",
        expiresAt: new Date(Date.now() + 60_000),
      },
      select: { id: true },
    });

    const targetReport = await prisma.issueReport.create({
      data: { userId: targetId, category: "BUG", subject: "תקלה", message: "משהו נשבר" },
      select: { id: true },
    });
    const friendReport = await prisma.issueReport.create({
      data: {
        userId: friendId,
        resolvedById: targetId,
        status: "RESOLVED",
        category: "BUG",
        subject: "טופל על ידי היוצא",
        message: "תיאור",
      },
      select: { id: true },
    });
    const friendMessage = await prisma.issueReportMessage.create({
      data: {
        reportId: friendReport.id,
        authorId: targetId,
        authorRole: "ADMIN",
        body: "תשובה",
      },
      select: { id: true },
    });
    await prisma.activityLog.create({
      data: { userId: targetId, action: "LOGIN" },
    });

    await expect(deleteOwnAccount(targetId)).resolves.toEqual({ ok: true });

    const account = await prisma.user.findUniqueOrThrow({ where: { id: targetId } });
    expect(account.disabledAt).not.toBeNull();
    expect(account.sessionVersion).toBe(1);
    expect(account.offlineEnabled).toBe(false);
    expect(account.isAdmin).toBe(false);

    expect(await prisma.recipe.count()).toBe(1);
    expect(
      (await prisma.recipe.findUniqueOrThrow({ where: { id: friendRecipe.id } })).categoryId,
    ).toBeNull();
    expect(await prisma.recipeCategory.count()).toBe(1);
    expect(await prisma.categoryShare.count()).toBe(0);
    expect(await prisma.ingredient.count()).toBe(0);
    expect(await prisma.instructionStep.count()).toBe(0);
    expect(await prisma.recipeSource.count()).toBe(0);
    expect(await prisma.cookingAttempt.count()).toBe(0);
    expect(await prisma.shoppingList.count()).toBe(0);
    expect(await prisma.shoppingListItem.count()).toBe(0);
    expect(await prisma.importJob.count()).toBe(0);
    expect(await prisma.conversationImport.count()).toBe(0);
    expect(await prisma.aiUsageEvent.count()).toBe(0);
    expect(await prisma.botChat.count()).toBe(0);
    expect(await prisma.botLinkCode.count()).toBe(0);
    expect(await prisma.mcpToken.count()).toBe(0);
    expect(await prisma.passwordResetToken.count()).toBe(0);
    expect(await prisma.inviteToken.count()).toBe(1);
    expect(
      (await prisma.inviteToken.findUniqueOrThrow({ where: { id: friendInvite.id } })).usedById,
    ).toBeNull();

    expect(
      (await prisma.issueReport.findUniqueOrThrow({ where: { id: targetReport.id } })).userId,
    ).toBeNull();
    expect(
      (await prisma.issueReport.findUniqueOrThrow({ where: { id: friendReport.id } })).resolvedById,
    ).toBeNull();
    expect(
      (await prisma.issueReportMessage.findUniqueOrThrow({ where: { id: friendMessage.id } }))
        .authorId,
    ).toBeNull();

    expect(await prisma.activityLog.count({ where: { userId: targetId } })).toBe(0);
    expect(await prisma.activityLog.count({ where: { action: "LOGIN" } })).toBe(1);
    const deletion = await prisma.activityLog.findFirstOrThrow({
      where: { action: "USER_DELETED", targetId },
    });
    expect(deletion).toMatchObject({
      userId: null,
      targetType: "user",
      targetLabel: "leaving",
    });
    expect(deletion.metadataJson).toContain('"bySelf":true');

    expect(await prisma.user.findUnique({ where: { id: friendId } })).not.toBeNull();
  });

  it("allows an admin to remove their own account and drops admin access", async () => {
    const adminId = await createUser("admin", { isAdmin: true });

    await expect(deleteOwnAccount(adminId)).resolves.toEqual({ ok: true });

    const admin = await prisma.user.findUniqueOrThrow({ where: { id: adminId } });
    expect(admin.disabledAt).not.toBeNull();
    expect(admin.isAdmin).toBe(false);
  });

  it("reports a missing account", async () => {
    await expect(deleteOwnAccount("missing")).resolves.toEqual({
      ok: false,
      reason: "notFound",
    });
  });
});
