import { beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "@/server/auth/password";
import { resetLoginRateLimitForTests } from "@/server/auth/login-limiter";
import { prisma } from "@/server/db";

import { authenticate } from "./authenticate";

const PASSWORD = "סיסמה-בדיקה-1";
const EMAIL = "meital@example.com";

async function seedUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@example.com`,
      displayName: "Meital",
      passwordHash: await hashPassword(PASSWORD),
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await prisma.activityLog.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
  resetLoginRateLimitForTests();
});

describe("authenticate", () => {
  it("accepts the right email and password", async () => {
    const userId = await seedUser();
    await expect(authenticate(EMAIL, PASSWORD)).resolves.toEqual({ ok: true, userId });
  });

  it("does not accept the username as a sign-in identifier", async () => {
    await seedUser();
    await expect(authenticate("meital", PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("normalizes case and surrounding whitespace", async () => {
    await seedUser();
    const result = await authenticate("  MEITAL@Example.COM ", PASSWORD);
    expect(result.ok).toBe(true);
  });

  it("rejects a wrong password and an unknown user with the same reason", async () => {
    await seedUser();
    await expect(authenticate(EMAIL, "wrong-password")).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
    await expect(authenticate("nobody@example.com", PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("rejects empty input without touching the database", async () => {
    await expect(authenticate("", PASSWORD)).resolves.toEqual({ ok: false, reason: "invalid" });
    await expect(authenticate(EMAIL, "")).resolves.toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects a disabled account with a distinct reason", async () => {
    const userId = await seedUser();
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });

    await expect(authenticate(EMAIL, PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "disabled",
    });
  });

  it("records login and failed-login activity", async () => {
    const userId = await seedUser();

    await authenticate(EMAIL, "wrong-password");
    await authenticate(EMAIL, PASSWORD);

    const actions = await prisma.activityLog.findMany({
      where: { userId },
      select: { action: true, metadataJson: true },
    });

    expect(actions.map((row) => row.action).sort()).toEqual(["LOGIN", "LOGIN_FAILED"]);
    const failed = actions.find((row) => row.action === "LOGIN_FAILED");
    expect(failed?.metadataJson).toContain("invalid");
  });

  it("cannot be bypassed by a concurrent burst of guesses", async () => {
    await seedUser();

    const results = await Promise.all(
      Array.from({ length: 20 }, () => authenticate(EMAIL, "wrong-password")),
    );
    const invalid = results.filter((result) => !result.ok && result.reason === "invalid");
    const rateLimited = results.filter(
      (result) => !result.ok && result.reason === "rateLimited",
    );

    // Only the reserved five may evaluate a password; the rest are refused before scrypt/DB work.
    expect(invalid).toHaveLength(5);
    expect(rateLimited).toHaveLength(15);

    const failedRows = await prisma.activityLog.count({
      where: { action: "LOGIN_FAILED", targetLabel: EMAIL },
    });
    expect(failedRows).toBe(5);

    await expect(authenticate(EMAIL, PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "rateLimited",
    });
  });

  it("throttles after repeated failures and clears on success", async () => {
    await seedUser();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await authenticate(EMAIL, "wrong-password");
    }

    await expect(authenticate(EMAIL, PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "rateLimited",
    });

    resetLoginRateLimitForTests();
    await expect(authenticate(EMAIL, PASSWORD)).resolves.toEqual({
      ok: true,
      userId: expect.any(String),
    });
  });
});
