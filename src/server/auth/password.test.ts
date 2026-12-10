import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "@/server/auth/password";

describe("hashPassword / verifyPassword", () => {
  it("stores a self-describing scrypt hash and never the password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    const parts = hash.split("$");

    expect(parts).toHaveLength(6);
    expect(parts[0]).toBe("scrypt");
    expect(hash).not.toContain("correct horse");
  });

  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("סיסמה-סודית-1");
    await expect(verifyPassword("סיסמה-סודית-1", hash)).resolves.toBe(true);
    await expect(verifyPassword("סיסמה-סודית-2", hash)).resolves.toBe(false);
  });

  it("produces a different salt for the same password", async () => {
    const [first, second] = await Promise.all([hashPassword("same"), hashPassword("same")]);
    expect(first).not.toBe(second);
    await expect(verifyPassword("same", first)).resolves.toBe(true);
    await expect(verifyPassword("same", second)).resolves.toBe(true);
  });

  it("rejects malformed stored hashes instead of throwing", async () => {
    await expect(verifyPassword("x", "")).resolves.toBe(false);
    await expect(verifyPassword("x", "bcrypt$abc")).resolves.toBe(false);
    await expect(verifyPassword("x", "scrypt$0$0$0$a$b")).resolves.toBe(false);
  });
});
