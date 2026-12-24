import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/db";

const mocks = vi.hoisted(() => ({
  claims: null as { userId: string; sessionVersion: number } | null,
}));

vi.mock("./session", () => ({
  readSessionClaims: async () => mocks.claims,
}));

import { getCurrentUser } from "./current-user";

async function createUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { username: "meital", email: "meital@example.com", displayName: "Meital", passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await prisma.user.deleteMany();
  mocks.claims = null;
});

describe("getCurrentUser session revocation", () => {
  it("accepts an active user whose session version matches", async () => {
    const userId = await createUser();
    mocks.claims = { userId, sessionVersion: 0 };

    await expect(getCurrentUser()).resolves.toMatchObject({ id: userId, username: "meital" });
  });

  it("rejects a session issued before a password reset or disable", async () => {
    const userId = await createUser();
    await prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
    });
    mocks.claims = { userId, sessionVersion: 0 };

    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it("rejects a disabled user even when the session version still matches", async () => {
    const userId = await createUser();
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });
    mocks.claims = { userId, sessionVersion: 0 };

    await expect(getCurrentUser()).resolves.toBeNull();
  });
});
