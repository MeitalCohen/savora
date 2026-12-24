import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import { verifyPassword } from "./password";
import { registerUser } from "./register";

beforeEach(async () => {
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

describe("registerUser", () => {
  it("creates an account with a normalized email and a hashed password", async () => {
    const result = await registerUser({
      email: "  Meital@Example.COM ",
      username: "Meital",
      password: "password-1234",
    });

    expect(result).toEqual({ ok: true, userId: expect.any(String) });
    if (!result.ok) return;

    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId } });
    expect(user.email).toBe("meital@example.com");
    expect(user.username).toBe("meital");
    expect(user.displayName).toBe("meital");
    expect(user.avatar).toBeNull();
    await expect(verifyPassword("password-1234", user.passwordHash)).resolves.toBe(true);
  });

  it("rejects an invalid email format, short password, or blank username", async () => {
    await expect(
      registerUser({ email: "not-an-email", username: "meital", password: "password-1234" }),
    ).resolves.toEqual({ ok: false, reason: "invalid" });
    await expect(
      registerUser({ email: "meital@example.com", username: "meital", password: "short" }),
    ).resolves.toEqual({ ok: false, reason: "invalid" });
    await expect(
      registerUser({ email: "meital@example.com", username: "", password: "password-1234" }),
    ).resolves.toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects a duplicate email regardless of case, and a duplicate username", async () => {
    await registerUser({
      email: "meital@example.com",
      username: "meital",
      password: "password-1234",
    });

    await expect(
      registerUser({
        email: "MEITAL@example.com",
        username: "someone",
        password: "password-1234",
      }),
    ).resolves.toEqual({ ok: false, reason: "emailTaken" });

    await expect(
      registerUser({
        email: "someone@example.com",
        username: "meital",
        password: "password-1234",
      }),
    ).resolves.toEqual({ ok: false, reason: "usernameTaken" });
  });

  it("records a signup activity row", async () => {
    const result = await registerUser({
      email: "meital@example.com",
      username: "meital",
      password: "password-1234",
    });
    if (!result.ok) throw new Error("expected signup to succeed");

    const rows = await prisma.activityLog.findMany({
      where: { userId: result.userId, action: "USER_SIGNED_UP" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.targetLabel).toBe("meital");
  });
});
