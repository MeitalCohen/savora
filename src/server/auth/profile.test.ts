import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { hashPassword, verifyPassword } from "./password";
import {
  changeUserPassword,
  updateProfileDetails,
  updateUserAvatar,
  updateUserEmail,
  updateUserOfflineEnabled,
} from "./profile";

const PASSWORD = "password-1234";

async function seedUser(username = "meital", email = "meital@example.com"): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email,
      displayName: username,
      passwordHash: await hashPassword(PASSWORD),
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

describe("profile updates", () => {
  it("updates username and display name, rejecting a taken username", async () => {
    const me = await seedUser();
    await seedUser("other", "other@example.com");

    await expect(
      updateProfileDetails(me, { username: "other", displayName: "Me" }),
    ).resolves.toEqual({ ok: false, reason: "usernameTaken" });

    await expect(
      updateProfileDetails(me, { username: "meital-new", displayName: "Meital W" }),
    ).resolves.toEqual({ ok: true });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.username).toBe("meital-new");
    expect(user.displayName).toBe("Meital W");
  });

  it("normalizes the email and rejects invalid or duplicate addresses", async () => {
    const me = await seedUser();
    await seedUser("other", "other@example.com");

    await expect(updateUserEmail(me, "not-an-email")).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
    await expect(updateUserEmail(me, "other@example.com")).resolves.toEqual({
      ok: false,
      reason: "emailTaken",
    });

    await expect(updateUserEmail(me, "  Meital.New@Example.COM ")).resolves.toEqual({
      ok: true,
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.email).toBe("meital.new@example.com");
  });

  it("stores an allowed avatar and clears it with an empty value", async () => {
    const me = await seedUser();

    await expect(updateUserAvatar(me, "🍰")).resolves.toEqual({ ok: true });
    let user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.avatar).toBe("🍰");

    await expect(updateUserAvatar(me, "🦄")).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });

    await expect(updateUserAvatar(me, "")).resolves.toEqual({ ok: true });
    user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.avatar).toBeNull();
  });

  it("turns device-local offline saving on and off", async () => {
    const me = await seedUser();

    let user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.offlineEnabled).toBe(false);

    await expect(updateUserOfflineEnabled(me, true)).resolves.toEqual({ ok: true });
    user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.offlineEnabled).toBe(true);

    await expect(updateUserOfflineEnabled(me, false)).resolves.toEqual({ ok: true });
    user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.offlineEnabled).toBe(false);

    await expect(updateUserOfflineEnabled("missing-user", true)).resolves.toEqual({
      ok: false,
      reason: "notFound",
    });
  });

  it("changes the password only after verifying the current one and revokes other sessions", async () => {
    const me = await seedUser();

    await expect(
      changeUserPassword(me, { currentPassword: "wrong-password", newPassword: "new-password-1" }),
    ).resolves.toEqual({ ok: false, reason: "wrongPassword" });

    await expect(
      changeUserPassword(me, { currentPassword: PASSWORD, newPassword: "new-password-1" }),
    ).resolves.toEqual({ ok: true });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: me } });
    expect(user.sessionVersion).toBe(1);
    await expect(verifyPassword("new-password-1", user.passwordHash)).resolves.toBe(true);
    await expect(verifyPassword(PASSWORD, user.passwordHash)).resolves.toBe(false);
  });
});
