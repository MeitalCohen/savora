import { beforeEach, describe, expect, it } from "vitest";

import { hashPassword } from "@/server/auth/password";
import { resetLoginRateLimitForTests } from "@/server/auth/login-limiter";
import { prisma } from "@/server/db";

import { authenticate } from "./authenticate";

const PASSWORD = "סיסמה-בדיקה-1";

async function seedUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: { username, displayName: "Meital", passwordHash: await hashPassword(PASSWORD) },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await prisma.cookingAttempt.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
  resetLoginRateLimitForTests();
});

describe("authenticate", () => {
  it("accepts the right credentials", async () => {
    const userId = await seedUser();
    await expect(authenticate("meital", PASSWORD)).resolves.toEqual({ ok: true, userId });
  });

  it("normalizes case and surrounding whitespace", async () => {
    await seedUser();
    const result = await authenticate("  MEITAL ", PASSWORD);
    expect(result.ok).toBe(true);
  });

  it("rejects a wrong password and an unknown user with the same reason", async () => {
    await seedUser();
    await expect(authenticate("meital", "wrong-password")).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
    await expect(authenticate("nobody", PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("rejects empty input without touching the database", async () => {
    await expect(authenticate("", PASSWORD)).resolves.toEqual({ ok: false, reason: "invalid" });
    await expect(authenticate("meital", "")).resolves.toEqual({ ok: false, reason: "invalid" });
  });

  it("throttles after repeated failures and clears on success", async () => {
    await seedUser();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await authenticate("meital", "wrong-password");
    }

    await expect(authenticate("meital", PASSWORD)).resolves.toEqual({
      ok: false,
      reason: "rateLimited",
    });

    resetLoginRateLimitForTests();
    await expect(authenticate("meital", PASSWORD)).resolves.toEqual({
      ok: true,
      userId: expect.any(String),
    });
  });
});
