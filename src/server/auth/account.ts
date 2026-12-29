import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

export type DeleteOwnAccountResult = { ok: true } | { ok: false; reason: "notFound" };

/**
 * Self-service account removal.
 *
 * The account row is kept as an inactive record (`disabledAt` + a bumped `sessionVersion`, so
 * every existing session is revoked), while everything the account owned is deleted. Surviving
 * audit/report rows are detached exactly like the admin's hard-delete cascade does: reports and
 * activity history stay for the admin area, with no link to the leaving account.
 *
 * The browser-local offline snapshot is removed by the client that calls this, since it only
 * exists on the device.
 */
export async function deleteOwnAccount(userId: string): Promise<DeleteOwnAccountResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true },
  });
  if (!user) return { ok: false, reason: "notFound" };

  await prisma.$transaction([
    // Owned content. Recipes cascade their ingredients, steps, sources, and attempts.
    prisma.recipe.deleteMany({ where: { ownerId: userId } }),
    prisma.recipeCategory.deleteMany({ where: { ownerId: userId } }),
    prisma.cookingAttempt.deleteMany({ where: { ownerId: userId } }),
    prisma.importJob.deleteMany({ where: { ownerId: userId } }),
    prisma.conversationImport.deleteMany({ where: { ownerId: userId } }),
    prisma.aiUsageEvent.deleteMany({ where: { ownerId: userId } }),
    prisma.shoppingList.deleteMany({ where: { ownerId: userId } }),
    prisma.shoppingListItem.deleteMany({ where: { ownerId: userId } }),
    prisma.botChat.deleteMany({ where: { ownerId: userId } }),
    prisma.botLinkCode.deleteMany({ where: { ownerId: userId } }),
    prisma.mcpToken.deleteMany({ where: { ownerId: userId } }),

    // Incoming folder shares and credential/invite dependencies.
    prisma.categoryShare.deleteMany({ where: { userId } }),
    prisma.passwordResetToken.deleteMany({ where: { userId } }),
    prisma.inviteToken.deleteMany({ where: { createdById: userId } }),
    prisma.inviteToken.updateMany({
      where: { usedById: userId },
      data: { usedById: null },
    }),

    // History and support conversations survive, detached from the inactive account.
    prisma.activityLog.updateMany({ where: { userId }, data: { userId: null } }),
    prisma.issueReport.updateMany({ where: { userId }, data: { userId: null } }),
    prisma.issueReport.updateMany({
      where: { resolvedById: userId },
      data: { resolvedById: null },
    }),
    prisma.issueReportMessage.updateMany({
      where: { authorId: userId },
      data: { authorId: null },
    }),

    prisma.user.update({
      where: { id: userId },
      data: {
        disabledAt: new Date(),
        sessionVersion: { increment: 1 },
        offlineEnabled: false,
        isAdmin: false,
      },
    }),
  ]);

  await logActivity({
    userId: null,
    action: "USER_DELETED",
    targetType: "user",
    targetId: userId,
    targetLabel: user.username,
    metadata: { bySelf: true },
  });

  return { ok: true };
}
