import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { hashPassword, verifyPassword } from "@/server/auth/password";
import { prisma } from "@/server/db";

const { sendEmailMock } = vi.hoisted(() => ({ sendEmailMock: vi.fn() }));

vi.mock("@/server/email/send", () => ({
  sendEmail: sendEmailMock,
}));

import {
  hashPasswordResetToken,
  inspectPasswordResetToken,
  PASSWORD_RESET_TTL_MINUTES,
  purgePasswordResetTokens,
  requestPasswordReset,
  resetPassword,
  resetPasswordRateLimitForTests,
} from "./password-reset";

const APP_BASE_URL = "https://savora.test";
const PASSWORD = "סיסמה-בדיקה-1";
const NEW_PASSWORD = "סיסמה-חדשה-2";
const EMAIL = "meital@example.com";
const originalAppBaseUrl = process.env.APP_BASE_URL;

async function seedUser(username = "meital", email = EMAIL): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email,
      displayName: "Meital",
      passwordHash: await hashPassword(PASSWORD),
    },
    select: { id: true },
  });
  return user.id;
}

/** Reads the token out of the reset link in the most recent "sent" email. */
function lastEmailedToken(): string {
  const call = sendEmailMock.mock.calls.at(-1)?.[0] as
    | { text: string; to: string; subject: string }
    | undefined;
  expect(call).toBeDefined();
  const match = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(call?.text ?? "");
  expect(match?.[1]).toBeTruthy();
  return match?.[1] as string;
}

beforeEach(async () => {
  await prisma.passwordResetToken.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
  resetPasswordRateLimitForTests();
  sendEmailMock.mockReset();
  sendEmailMock.mockResolvedValue({ ok: true });
  process.env.APP_BASE_URL = APP_BASE_URL;
});

afterAll(() => {
  if (originalAppBaseUrl === undefined) delete process.env.APP_BASE_URL;
  else process.env.APP_BASE_URL = originalAppBaseUrl;
});

describe("requestPasswordReset", () => {
  it("stores only a hash of the token and emails the link", async () => {
    const userId = await seedUser();

    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });

    const token = lastEmailedToken();
    const rows = await prisma.passwordResetToken.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(hashPasswordResetToken(token));
    expect(rows[0]?.tokenHash).not.toBe(token);
    expect(rows[0]?.usedAt).toBeNull();

    const call = sendEmailMock.mock.calls[0]?.[0] as { to: string; text: string };
    expect(call.to).toBe(EMAIL);
    expect(call.text).toContain(`${APP_BASE_URL}/reset-password?token=${token}`);

    // expiresAt is computed in JS a few milliseconds before the DB default createdAt.
    const ttlMs = (rows[0]?.expiresAt.getTime() ?? 0) - Date.now();
    const fullTtlMs = PASSWORD_RESET_TTL_MINUTES * 60 * 1000;
    expect(ttlMs).toBeGreaterThan(fullTtlMs - 10_000);
    expect(ttlMs).toBeLessThanOrEqual(fullTtlMs);
  });

  it("answers identically for an unknown address, without sending or storing anything", async () => {
    await expect(requestPasswordReset("nobody@example.com")).resolves.toEqual({ ok: true });
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("does not send a link to a disabled account", async () => {
    const userId = await seedUser();
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });

    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("never lets a missing APP_BASE_URL throw out of the request", async () => {
    await seedUser();
    process.env.APP_BASE_URL = "";

    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("still answers ok when the email provider is not configured", async () => {
    await seedUser();
    sendEmailMock.mockResolvedValue({ ok: false, reason: "notConfigured" });

    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });
  });

  it("rejects a malformed email", async () => {
    await expect(requestPasswordReset("not-an-email")).resolves.toEqual({
      ok: false,
      reason: "invalidEmail",
    });
  });

  it("rate limits repeated requests for the same address", async () => {
    await seedUser();

    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });
    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });
    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({ ok: true });
    await expect(requestPasswordReset(EMAIL)).resolves.toEqual({
      ok: false,
      reason: "rateLimited",
    });
  });

  it("invalidates earlier unused links when a new one is requested", async () => {
    await seedUser();

    await requestPasswordReset(EMAIL);
    const firstToken = lastEmailedToken();
    await requestPasswordReset(EMAIL);
    const secondToken = lastEmailedToken();
    expect(firstToken).not.toBe(secondToken);

    await expect(inspectPasswordResetToken(firstToken)).resolves.toEqual({ valid: false });
    await expect(inspectPasswordResetToken(secondToken)).resolves.toEqual({ valid: true });
  });
});

describe("inspectPasswordResetToken", () => {
  it("accepts only a live, unused token", async () => {
    const userId = await seedUser();
    const hash = hashPasswordResetToken("a".repeat(43));
    await prisma.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });

    await expect(inspectPasswordResetToken("a".repeat(43))).resolves.toEqual({ valid: true });
    await expect(inspectPasswordResetToken("b".repeat(43))).resolves.toEqual({ valid: false });
    await expect(inspectPasswordResetToken("short")).resolves.toEqual({ valid: false });
  });

  it("rejects an expired token", async () => {
    const userId = await seedUser();
    const token = "c".repeat(43);
    await prisma.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hashPasswordResetToken(token),
        expiresAt: new Date(Date.now() - 1_000),
      },
    });

    await expect(inspectPasswordResetToken(token)).resolves.toEqual({ valid: false });
  });
});

describe("resetPassword", () => {
  it("sets the new password, bumps the session version, and consumes the token", async () => {
    const userId = await seedUser();
    await requestPasswordReset(EMAIL);
    const token = lastEmailedToken();

    await expect(resetPassword(token, NEW_PASSWORD)).resolves.toEqual({ ok: true, userId });

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true, sessionVersion: true },
    });
    expect(user.sessionVersion).toBe(1);
    await expect(verifyPassword(PASSWORD, user.passwordHash)).resolves.toBe(false);
    await expect(verifyPassword(NEW_PASSWORD, user.passwordHash)).resolves.toBe(true);

    const row = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId } });
    expect(row.usedAt).not.toBeNull();

    // The same link is strictly single-use.
    await expect(resetPassword(token, "עוד-סיסמה-3")).resolves.toEqual({
      ok: false,
      reason: "invalidToken",
    });
  });

  it("records the reset in the activity log as an email reset", async () => {
    const userId = await seedUser();
    await requestPasswordReset(EMAIL);

    await resetPassword(lastEmailedToken(), NEW_PASSWORD);

    const log = await prisma.activityLog.findFirstOrThrow({
      where: { userId, action: "USER_PASSWORD_RESET" },
    });
    expect(log.metadataJson).toContain("email");
  });

  it("rejects expired and unknown tokens with the same reason", async () => {
    const userId = await seedUser();
    const expiredToken = "d".repeat(43);
    await prisma.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hashPasswordResetToken(expiredToken),
        expiresAt: new Date(Date.now() - 1_000),
      },
    });

    await expect(resetPassword(expiredToken, NEW_PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalidToken",
    });
    await expect(resetPassword("e".repeat(43), NEW_PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalidToken",
    });
    await expect(resetPassword("short", NEW_PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalidToken",
    });
  });

  it("rejects a short password without consuming the token", async () => {
    await seedUser();
    await requestPasswordReset(EMAIL);
    const token = lastEmailedToken();

    await expect(resetPassword(token, "short")).resolves.toEqual({
      ok: false,
      reason: "invalidPassword",
    });
    await expect(inspectPasswordResetToken(token)).resolves.toEqual({ valid: true });
  });

  it("rejects a token belonging to a disabled account", async () => {
    const userId = await seedUser();
    await requestPasswordReset(EMAIL);
    const token = lastEmailedToken();
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });

    await expect(resetPassword(token, NEW_PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalidToken",
    });
  });
});

describe("purgePasswordResetTokens", () => {
  it("removes expired tokens and keeps live ones", async () => {
    const userId = await seedUser();
    const now = new Date();
    const expired = await prisma.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hashPasswordResetToken("f".repeat(43)),
        expiresAt: new Date(now.getTime() - 1_000),
      },
      select: { id: true },
    });
    const live = await prisma.passwordResetToken.create({
      data: {
        userId,
        tokenHash: hashPasswordResetToken("g".repeat(43)),
        expiresAt: new Date(now.getTime() + 60_000),
      },
      select: { id: true },
    });

    await expect(purgePasswordResetTokens(now)).resolves.toBe(1);
    expect(await prisma.passwordResetToken.findUnique({ where: { id: expired.id } })).toBeNull();
    expect(await prisma.passwordResetToken.findUnique({ where: { id: live.id } })).not.toBeNull();
  });
});
