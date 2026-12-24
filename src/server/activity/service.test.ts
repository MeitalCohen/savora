import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { listActivity, logActivity, purgeOldActivity } from "./service";

async function resetDatabase(): Promise<void> {
  // Deleting users cascades to every owner-scoped table, but activity rows have ON DELETE SET NULL,
  // so clear them explicitly to keep tests independent.
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string, displayName = username): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("logActivity", () => {
  it("stores the actor, target snapshot, and structured metadata", async () => {
    const userId = await createUser("meital", "Meital");

    await logActivity({
      userId,
      action: "RECIPE_CREATED",
      targetType: "recipe",
      targetId: "recipe-1",
      targetLabel: "עוגת תפוזים",
      metadata: { channel: "WEBSITE" },
    });

    const page = await listActivity();

    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      action: "RECIPE_CREATED",
      actor: { id: userId, username: "meital", displayName: "Meital" },
      targetType: "recipe",
      targetId: "recipe-1",
      targetLabel: "עוגת תפוזים",
      metadata: { channel: "WEBSITE" },
    });
    expect(page.items[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("keeps history after the actor is deleted", async () => {
    const userId = await createUser("meital");

    await logActivity({ userId, action: "LOGIN" });
    await prisma.user.delete({ where: { id: userId } });

    const page = await listActivity();
    expect(page.total).toBe(1);
    expect(page.items[0].actor).toBeNull();
    expect(page.items[0].action).toBe("LOGIN");
  });
});

describe("purgeOldActivity", () => {
  it("removes rows older than the retention window and keeps recent ones", async () => {
    const userId = await createUser("meital");
    const now = new Date("2026-06-01T12:00:00.000Z");

    await prisma.activityLog.createMany({
      data: [
        { userId, action: "LOGIN", createdAt: new Date("2026-01-01T00:00:00.000Z") },
        { userId, action: "LOGIN", createdAt: new Date("2026-05-20T00:00:00.000Z") },
      ],
    });

    await expect(purgeOldActivity(now)).resolves.toBe(1);

    const remaining = await listActivity();
    expect(remaining.total).toBe(1);
    expect(remaining.items[0].createdAt).toBe("2026-05-20T00:00:00.000Z");
  });
});

describe("listActivity", () => {
  it("filters by actor, by action, and by anything involving a user", async () => {
    const adminId = await createUser("admin");
    const targetId = await createUser("target");

    await logActivity({ userId: targetId, action: "LOGIN" });
    await logActivity({
      userId: adminId,
      action: "USER_DISABLED",
      targetType: "user",
      targetId,
      targetLabel: "target",
    });
    await logActivity({ userId: adminId, action: "LOGIN" });

    const byActor = await listActivity({ userId: targetId });
    expect(byActor.items.map((item) => item.action)).toEqual(["LOGIN"]);

    const involving = await listActivity({ involvesUserId: targetId });
    expect(involving.items.map((item) => item.action).sort()).toEqual(["LOGIN", "USER_DISABLED"]);

    const byAction = await listActivity({ action: "USER_DISABLED" });
    expect(byAction.total).toBe(1);
    expect(byAction.items[0].targetLabel).toBe("target");
  });

  it("filters by an inclusive date range", async () => {
    const userId = await createUser("meital");

    await prisma.activityLog.createMany({
      data: [
        { userId, action: "LOGIN", createdAt: new Date("2026-01-01T10:00:00.000Z") },
        { userId, action: "LOGIN", createdAt: new Date("2026-01-02T10:00:00.000Z") },
        { userId, action: "LOGIN", createdAt: new Date("2026-01-03T10:00:00.000Z") },
      ],
    });

    const page = await listActivity({
      from: new Date("2026-01-02T00:00:00.000Z"),
      to: new Date("2026-01-03T00:00:00.000Z"),
    });

    expect(page.total).toBe(1);
    expect(page.items[0].createdAt).toBe("2026-01-02T10:00:00.000Z");
  });

  it("orders newest first, paginates, and clamps an out-of-range page", async () => {
    const userId = await createUser("meital");

    await prisma.activityLog.createMany({
      data: [
        { userId, action: "LOGIN", createdAt: new Date("2026-01-01T10:00:00.000Z") },
        { userId, action: "LOGOUT", createdAt: new Date("2026-01-02T10:00:00.000Z") },
        { userId, action: "LOGIN", createdAt: new Date("2026-01-03T10:00:00.000Z") },
      ],
    });

    const first = await listActivity({ page: 1, pageSize: 2 });
    expect(first.page).toBe(1);
    expect(first.pageCount).toBe(2);
    expect(first.items.map((item) => item.createdAt)).toEqual([
      "2026-01-03T10:00:00.000Z",
      "2026-01-02T10:00:00.000Z",
    ]);

    const second = await listActivity({ page: 2, pageSize: 2 });
    expect(second.items.map((item) => item.action)).toEqual(["LOGIN"]);

    const beyond = await listActivity({ page: 99, pageSize: 2 });
    expect(beyond.page).toBe(2);
    expect(beyond.items).toHaveLength(1);
  });
});
