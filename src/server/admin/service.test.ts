import { beforeEach, describe, expect, it } from "vitest";

import { listActivity, logActivity } from "@/server/activity/service";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { prisma } from "@/server/db";
import { submitImport } from "@/server/import/service";

import {
  deleteUser,
  getAdminStats,
  getAdminUser,
  listAdminUsers,
  resetUserPassword,
  setUserDisabled,
} from "./service";

async function resetDatabase(): Promise<void> {
  await prisma.issueReport.deleteMany();
  await prisma.activityLog.deleteMany();
  // Cascades to recipes, import jobs, shopping lists, bot chats, and link codes.
  await prisma.user.deleteMany();
}

async function createUser(
  username: string,
  options: { isAdmin?: boolean; displayName?: string; password?: string } = {},
): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,

      email: `${username}@example.com`,
      displayName: options.displayName ?? username,
      passwordHash: await hashPassword(options.password ?? "password-1234"),
      isAdmin: options.isAdmin ?? false,
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("admin user queries", () => {
  it("lists users with counts and last activity, and computes stats", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const targetId = await createUser("target", { displayName: "Target" });

    await prisma.recipe.create({ data: { ownerId: targetId, title: "עוגה" } });
    await prisma.importJob.create({
      data: {
        ownerId: targetId,
        submittedUrl: "https://example.com/recipe",
        inputChannel: "WEBSITE",
      },
    });
    await logActivity({ userId: targetId, action: "LOGIN" });

    const users = await listAdminUsers();
    expect(users.map((user) => user.username)).toEqual(["admin", "target"]);

    const target = users.find((user) => user.id === targetId);
    expect(target).toMatchObject({
      displayName: "Target",
      isAdmin: false,
      disabledAt: null,
      recipeCount: 1,
      importCount: 1,
      shoppingListCount: 0,
      botChatCount: 0,
    });
    expect(target?.lastActivityAt).not.toBeNull();

    const admin = users.find((user) => user.id === adminId);
    expect(admin?.isAdmin).toBe(true);
    expect(admin?.lastActivityAt).toBeNull();

    await expect(getAdminUser(targetId)).resolves.toMatchObject({ username: "target" });
    await expect(getAdminUser("missing")).resolves.toBeNull();

    await expect(getAdminStats()).resolves.toEqual({
      totalUsers: 2,
      activeUsers: 2,
      adminUsers: 1,
      totalRecipes: 1,
      totalImports: 1,
      openIssueReports: 0,
    });
  });
});

describe("setUserDisabled", () => {
  it("refuses non-admin actors and unknown targets", async () => {
    const actorId = await createUser("actor");
    const targetId = await createUser("target");
    const adminId = await createUser("admin", { isAdmin: true });

    await expect(setUserDisabled(actorId, targetId, true)).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
    await expect(setUserDisabled(adminId, "missing", true)).resolves.toEqual({
      ok: false,
      reason: "notFound",
    });
    await expect(setUserDisabled(adminId, adminId, true)).resolves.toEqual({
      ok: false,
      reason: "self",
    });
  });

  it("disables and re-enables an account, logs it, and blocks new imports while disabled", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const targetId = await createUser("target");

    await expect(setUserDisabled(adminId, targetId, true)).resolves.toEqual({ ok: true });

    const disabled = await prisma.user.findUniqueOrThrow({
      where: { id: targetId },
      select: { disabledAt: true, sessionVersion: true },
    });
    expect(disabled.disabledAt).not.toBeNull();
    expect(disabled.sessionVersion).toBe(1);

    await expect(
      submitImport({
        ownerId: targetId,
        url: "https://example.com/recipe",
        inputChannel: "WEBSITE",
      }),
    ).resolves.toMatchObject({ ok: false, code: "ACCOUNT_DISABLED" });
    expect(await prisma.importJob.count()).toBe(0);

    // A repeated disable is a no-op and does not duplicate the audit row.
    await expect(setUserDisabled(adminId, targetId, true)).resolves.toEqual({ ok: true });
    const stillDisabled = await prisma.user.findUniqueOrThrow({
      where: { id: targetId },
      select: { sessionVersion: true },
    });
    expect(stillDisabled.sessionVersion).toBe(1);
    const disabledPage = await listActivity({ action: "USER_DISABLED" });
    expect(disabledPage.total).toBe(1);
    expect(disabledPage.items[0]).toMatchObject({
      actor: { id: adminId, username: "admin" },
      targetType: "user",
      targetId,
      targetLabel: "target",
    });

    await expect(setUserDisabled(adminId, targetId, false)).resolves.toEqual({ ok: true });
    const enabled = await prisma.user.findUniqueOrThrow({
      where: { id: targetId },
      select: { disabledAt: true, sessionVersion: true },
    });
    expect(enabled.disabledAt).toBeNull();
    expect(enabled.sessionVersion).toBe(1);

    const involving = await listActivity({ involvesUserId: targetId });
    expect(involving.items.map((item) => item.action).sort()).toEqual([
      "USER_DISABLED",
      "USER_ENABLED",
    ]);
  });
});

describe("resetUserPassword", () => {
  it("replaces the stored hash and logs the reset", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const targetId = await createUser("target", { password: "old-password-1" });

    await expect(resetUserPassword(adminId, targetId, "new-password-2")).resolves.toEqual({
      ok: true,
    });

    const target = await prisma.user.findUniqueOrThrow({
      where: { id: targetId },
      select: { passwordHash: true, sessionVersion: true },
    });
    await expect(verifyPassword("new-password-2", target.passwordHash)).resolves.toBe(true);
    await expect(verifyPassword("old-password-1", target.passwordHash)).resolves.toBe(false);
    expect(target.sessionVersion).toBe(1);

    const page = await listActivity({ action: "USER_PASSWORD_RESET" });
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      actor: { id: adminId },
      targetId,
      targetLabel: "target",
    });
  });

  it("refuses a non-admin actor", async () => {
    const actorId = await createUser("actor");
    const targetId = await createUser("target");

    await expect(resetUserPassword(actorId, targetId, "new-password-2")).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
  });
});

describe("deleteUser", () => {
  it("deletes the account and its data, keeps history, and logs the deletion", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const targetId = await createUser("target");

    await prisma.recipe.create({ data: { ownerId: targetId, title: "זמני" } });
    await logActivity({ userId: targetId, action: "LOGIN" });

    await expect(deleteUser(adminId, targetId)).resolves.toEqual({ ok: true });

    expect(await prisma.user.findUnique({ where: { id: targetId } })).toBeNull();
    expect(await prisma.recipe.count()).toBe(0);

    const deletions = await listActivity({ action: "USER_DELETED" });
    expect(deletions.items[0]).toMatchObject({
      actor: { id: adminId },
      targetId,
      targetLabel: "target",
    });

    // The removed user's own history survives with no actor attached.
    const logins = await listActivity({ action: "LOGIN" });
    expect(logins.total).toBe(1);
    expect(logins.items[0].actor).toBeNull();
  });

  it("refuses to delete the actor's own account or let a non-admin delete", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const actorId = await createUser("actor");
    const targetId = await createUser("target");

    await expect(deleteUser(adminId, adminId)).resolves.toEqual({ ok: false, reason: "self" });
    await expect(deleteUser(actorId, targetId)).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(await prisma.user.findUnique({ where: { id: targetId } })).not.toBeNull();
  });

  it("can remove a disabled admin without affecting the active admin count", async () => {
    const adminId = await createUser("admin", { isAdmin: true });
    const targetId = await createUser("old-admin", { isAdmin: true });
    await prisma.user.update({
      where: { id: targetId },
      data: { disabledAt: new Date() },
    });

    await expect(deleteUser(adminId, targetId)).resolves.toEqual({ ok: true });
    expect(await prisma.user.findUnique({ where: { id: targetId } })).toBeNull();
  });
});
