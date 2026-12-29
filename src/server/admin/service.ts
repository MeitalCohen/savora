import type { Prisma } from "@/generated/prisma/client";

import { logActivity } from "@/server/activity/service";
import { hashPassword } from "@/server/auth/password";
import { prisma } from "@/server/db";

/**
 * Admin queries and account management.
 *
 * Every mutation re-checks that the actor is an active admin — the admin pages hide the UI from
 * non-admins, but Server Actions are reachable by direct POST, so the same rule lives here.
 * Destructive actions are also refused on the actor's own account, and the last active admin can
 * never be disabled or deleted, so the deployment cannot lock itself out.
 */

export type AdminMutationFailure = "forbidden" | "notFound" | "self" | "lastAdmin";

export type AdminMutationResult =
  | { ok: true }
  | { ok: false; reason: AdminMutationFailure };

export type AdminUserDto = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  disabledAt: string | null;
  createdAt: string;
  recipeCount: number;
  importCount: number;
  shoppingListCount: number;
  botChatCount: number;
  lastActivityAt: string | null;
};

export type AdminStats = {
  totalUsers: number;
  activeUsers: number;
  adminUsers: number;
  totalRecipes: number;
  totalImports: number;
  /** Issue reports / contact requests that are not resolved yet. */
  openIssueReports: number;
};

const userSelect = {
  id: true,
  username: true,
  email: true,
  displayName: true,
  isAdmin: true,
  disabledAt: true,
  createdAt: true,
  _count: {
    select: {
      recipes: true,
      importJobs: true,
      shoppingLists: true,
      botChats: true,
    },
  },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

export async function listAdminUsers(): Promise<AdminUserDto[]> {
  const rows = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: userSelect,
  });
  const lastByUser = await lastActivityByUser(rows.map((row) => row.id));

  return rows.map((row) => toUserDto(row, lastByUser.get(row.id) ?? null));
}

export type AdminUsersPageResult = {
  items: AdminUserDto[];
  total: number;
  page: number;
  pageCount: number;
};

/**
 * Paginated admin user list. An out-of-range page is clamped to the last page, so a stale URL or
 * a user deleted while paginating never renders an empty table by accident.
 */
export async function listAdminUsersPage({
  page = 1,
  pageSize = 20,
}: {
  page?: number;
  pageSize?: number;
} = {}): Promise<AdminUsersPageResult> {
  const total = await prisma.user.count();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);

  const rows = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: userSelect,
    skip: (safePage - 1) * pageSize,
    take: pageSize,
  });
  const lastByUser = await lastActivityByUser(rows.map((row) => row.id));

  return {
    items: rows.map((row) => toUserDto(row, lastByUser.get(row.id) ?? null)),
    total,
    page: safePage,
    pageCount,
  };
}

async function lastActivityByUser(ids: string[]): Promise<Map<string, Date>> {
  if (ids.length === 0) return new Map();

  const activity = await prisma.activityLog.groupBy({
    by: ["userId"],
    where: { userId: { in: ids } },
    _max: { createdAt: true },
  });

  const lastByUser = new Map<string, Date>();
  for (const row of activity) {
    if (row.userId && row._max.createdAt) lastByUser.set(row.userId, row._max.createdAt);
  }
  return lastByUser;
}

export async function getAdminUser(id: string): Promise<AdminUserDto | null> {
  const row = await prisma.user.findUnique({ where: { id }, select: userSelect });
  if (!row) return null;

  const last = await prisma.activityLog.findFirst({
    where: { userId: id },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  return toUserDto(row, last?.createdAt ?? null);
}

export async function getAdminStats(): Promise<AdminStats> {
  const [totalUsers, activeUsers, adminUsers, totalRecipes, totalImports, openIssueReports] =
    await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { disabledAt: null } }),
      prisma.user.count({ where: { isAdmin: true } }),
      prisma.recipe.count(),
      prisma.importJob.count(),
      prisma.issueReport.count({ where: { status: { not: "RESOLVED" } } }),
    ]);

  return { totalUsers, activeUsers, adminUsers, totalRecipes, totalImports, openIssueReports };
}

/** Disable or re-enable a user. A disabled account cannot sign in or submit new imports. */
export async function setUserDisabled(
  actorId: string,
  targetId: string,
  disabled: boolean,
): Promise<AdminMutationResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };
  if (actorId === targetId) return { ok: false, reason: "self" };

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, username: true, isAdmin: true, disabledAt: true },
  });
  if (!target) return { ok: false, reason: "notFound" };

  if (disabled === (target.disabledAt !== null)) return { ok: true };

  if (disabled && target.isAdmin) {
    const activeAdmins = await prisma.user.count({
      where: { isAdmin: true, disabledAt: null },
    });
    if (activeAdmins <= 1) return { ok: false, reason: "lastAdmin" };
  }

  await prisma.user.update({
    where: { id: targetId },
    data: {
      disabledAt: disabled ? new Date() : null,
      // A disable revokes every session token issued before it, so re-enabling the account
      // later cannot silently resurrect an old (possibly stolen) session.
      ...(disabled ? { sessionVersion: { increment: 1 } } : {}),
    },
  });

  await logActivity({
    userId: actorId,
    action: disabled ? "USER_DISABLED" : "USER_ENABLED",
    targetType: "user",
    targetId,
    targetLabel: target.username,
  });

  return { ok: true };
}

/** Sets a new password for an account. The admin knows the plaintext only while submitting. */
export async function resetUserPassword(
  actorId: string,
  targetId: string,
  password: string,
): Promise<AdminMutationResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, username: true },
  });
  if (!target) return { ok: false, reason: "notFound" };

  const passwordHash = await hashPassword(password);
  await prisma.user.update({
    where: { id: targetId },
    data: { passwordHash, sessionVersion: { increment: 1 } },
  });

  await logActivity({
    userId: actorId,
    action: "USER_PASSWORD_RESET",
    targetType: "user",
    targetId,
    targetLabel: target.username,
  });

  return { ok: true };
}

/** Deletes an account and everything it owns (recipes, lists, imports, bot links via cascade). */
export async function deleteUser(
  actorId: string,
  targetId: string,
): Promise<AdminMutationResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };
  if (actorId === targetId) return { ok: false, reason: "self" };

  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, username: true, isAdmin: true, disabledAt: true },
  });
  if (!target) return { ok: false, reason: "notFound" };

  if (target.isAdmin && target.disabledAt === null) {
    const activeAdmins = await prisma.user.count({
      where: { isAdmin: true, disabledAt: null },
    });
    if (activeAdmins <= 1) return { ok: false, reason: "lastAdmin" };
  }

  await prisma.user.delete({ where: { id: targetId } });

  // Logged after deletion: the actor is the surviving admin, the target is the removed account.
  await logActivity({
    userId: actorId,
    action: "USER_DELETED",
    targetType: "user",
    targetId,
    targetLabel: target.username,
  });

  return { ok: true };
}

async function isActiveAdmin(actorId: string): Promise<boolean> {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { isAdmin: true, disabledAt: true },
  });
  return actor !== null && actor.isAdmin && actor.disabledAt === null;
}

function toUserDto(row: UserRow, lastActivityAt: Date | null): AdminUserDto {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.displayName,
    isAdmin: row.isAdmin,
    disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    recipeCount: row._count.recipes,
    importCount: row._count.importJobs,
    shoppingListCount: row._count.shoppingLists,
    botChatCount: row._count.botChats,
    lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
  };
}
