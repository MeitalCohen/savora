import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  createInvite,
  hashInviteToken,
  inspectInvite,
  listInvites,
  revokeInvite,
} from "./invites";
import { registerUser } from "./register";

const previousSignupEnabled = process.env.SIGNUP_ENABLED;

beforeEach(async () => {
  delete process.env.SIGNUP_ENABLED;
  await prisma.activityLog.deleteMany();
  await prisma.issueReport.deleteMany();
  await prisma.inviteToken.deleteMany();
  await prisma.user.deleteMany();
});

afterEach(() => {
  if (previousSignupEnabled === undefined) delete process.env.SIGNUP_ENABLED;
  else process.env.SIGNUP_ENABLED = previousSignupEnabled;
});

async function createAdmin() {
  return prisma.user.create({
    data: {
      username: "admin",
      email: "admin@example.com",
      displayName: "Admin",
      passwordHash: "scrypt$test",
      isAdmin: true,
    },
    select: { id: true },
  });
}

describe("invitations", () => {
  it("stores only the token hash and lists the invite as active", async () => {
    const admin = await createAdmin();
    const created = await createInvite(admin.id, { note: "  Dana  ", expiresInDays: 30 });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const row = await prisma.inviteToken.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.tokenHash).toBe(hashInviteToken(created.token));
    expect(row.tokenHash).not.toBe(created.token);
    expect(row.note).toBe("Dana");
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);

    await expect(inspectInvite(created.token)).resolves.toEqual({
      valid: true,
      id: created.id,
    });

    const list = await listInvites();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: created.id, note: "Dana", status: "active" });
    expect(JSON.stringify(list)).not.toContain(created.token);
  });

  it("requires an invite while signup is closed and consumes it on registration", async () => {
    process.env.SIGNUP_ENABLED = "false";
    const admin = await createAdmin();
    const created = await createInvite(admin.id, { note: "Dana" });
    if (!created.ok) throw new Error("expected invite creation to succeed");

    await expect(
      registerUser({
        email: "noinvite@example.com",
        username: "noinvite",
        password: "password-1234",
      }),
    ).resolves.toEqual({ ok: false, reason: "inviteRequired" });

    const result = await registerUser({
      email: "dana@example.com",
      username: "dana",
      password: "password-1234",
      inviteToken: created.token,
    });
    expect(result).toEqual({ ok: true, userId: expect.any(String) });
    if (!result.ok) return;

    const row = await prisma.inviteToken.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.usedAt).not.toBeNull();
    expect(row.usedById).toBe(result.userId);
    await expect(inspectInvite(created.token)).resolves.toEqual({
      valid: false,
      state: "used",
    });

    const redeemed = await prisma.activityLog.findFirst({
      where: { action: "INVITE_REDEEMED", targetId: created.id },
    });
    expect(redeemed?.userId).toBe(result.userId);

    // The same link cannot create a second account.
    await expect(
      registerUser({
        email: "second@example.com",
        username: "second",
        password: "password-1234",
        inviteToken: created.token,
      }),
    ).resolves.toEqual({ ok: false, reason: "inviteInvalid" });

    const list = await listInvites();
    expect(list[0]).toMatchObject({ status: "used", usedByUsername: "dana" });
  });

  it("rejects expired and revoked invitations", async () => {
    process.env.SIGNUP_ENABLED = "false";
    const admin = await createAdmin();

    const expired = await createInvite(admin.id, { note: "expired" });
    if (!expired.ok) throw new Error("expected invite creation to succeed");
    await prisma.inviteToken.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(
      registerUser({
        email: "expired@example.com",
        username: "expired",
        password: "password-1234",
        inviteToken: expired.token,
      }),
    ).resolves.toEqual({ ok: false, reason: "inviteInvalid" });
    await expect(inspectInvite(expired.token)).resolves.toEqual({
      valid: false,
      state: "expired",
    });

    const revoked = await createInvite(admin.id, { note: "revoked" });
    if (!revoked.ok) throw new Error("expected invite creation to succeed");
    await expect(revokeInvite(admin.id, revoked.id)).resolves.toEqual({ ok: true });
    await expect(
      registerUser({
        email: "revoked@example.com",
        username: "revoked",
        password: "password-1234",
        inviteToken: revoked.token,
      }),
    ).resolves.toEqual({ ok: false, reason: "inviteInvalid" });
    await expect(inspectInvite(revoked.token)).resolves.toEqual({
      valid: false,
      state: "revoked",
    });
  });

  it("allows registration without an invite while signup is open, and consumes a valid one when provided", async () => {
    const admin = await createAdmin();

    const open = await registerUser({
      email: "open@example.com",
      username: "open",
      password: "password-1234",
    });
    expect(open.ok).toBe(true);

    // An unusable invite does not block registration while signup is open.
    const invalid = await registerUser({
      email: "invalid@example.com",
      username: "invalid",
      password: "password-1234",
      inviteToken: "not-a-real-invite-token-value",
    });
    expect(invalid.ok).toBe(true);

    const created = await createInvite(admin.id, { note: "valid" });
    if (!created.ok) throw new Error("expected invite creation to succeed");
    const viaInvite = await registerUser({
      email: "invited@example.com",
      username: "invited",
      password: "password-1234",
      inviteToken: created.token,
    });
    expect(viaInvite.ok).toBe(true);
    const row = await prisma.inviteToken.findUniqueOrThrow({ where: { id: created.id } });
    expect(row.usedAt).not.toBeNull();
  });

  it("lets only one concurrent registration redeem the same invite", async () => {
    process.env.SIGNUP_ENABLED = "false";
    const admin = await createAdmin();
    const created = await createInvite(admin.id, { note: "race" });
    if (!created.ok) throw new Error("expected invite creation to succeed");

    const results = await Promise.all([
      registerUser({
        email: "first@example.com",
        username: "first",
        password: "password-1234",
        inviteToken: created.token,
      }),
      registerUser({
        email: "second@example.com",
        username: "second",
        password: "password-1234",
        inviteToken: created.token,
      }),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([
      { ok: false, reason: "inviteInvalid" },
    ]);
    // Admin + exactly one invited account.
    await expect(prisma.user.count()).resolves.toBe(2);
  });

  it("only lets active admins create or revoke invites", async () => {
    const admin = await createAdmin();
    const member = await prisma.user.create({
      data: {
        username: "member",
        email: "member@example.com",
        displayName: "Member",
        passwordHash: "scrypt$test",
      },
      select: { id: true },
    });
    const disabledAdmin = await prisma.user.create({
      data: {
        username: "disabledadmin",
        email: "disabled@example.com",
        displayName: "Disabled",
        passwordHash: "scrypt$test",
        isAdmin: true,
        disabledAt: new Date(),
      },
      select: { id: true },
    });

    await expect(createInvite(member.id, { note: "x" })).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
    await expect(createInvite(disabledAdmin.id, { note: "x" })).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });

    const created = await createInvite(admin.id, { note: "x" });
    if (!created.ok) throw new Error("expected invite creation to succeed");
    await expect(revokeInvite(member.id, created.id)).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
    await expect(revokeInvite(admin.id, "missing-id")).resolves.toEqual({
      ok: false,
      reason: "notFound",
    });
  });

  it("refuses to revoke an already-used invite", async () => {
    const admin = await createAdmin();
    const created = await createInvite(admin.id, { note: "used" });
    if (!created.ok) throw new Error("expected invite creation to succeed");

    const result = await registerUser({
      email: "used@example.com",
      username: "used",
      password: "password-1234",
      inviteToken: created.token,
    });
    expect(result.ok).toBe(true);

    await expect(revokeInvite(admin.id, created.id)).resolves.toEqual({
      ok: false,
      reason: "alreadyUsed",
    });
  });
});
