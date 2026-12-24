import { describe, expect, it } from "vitest";

import {
  signSessionToken,
  verifySessionToken,
  verifySessionTokenClaims,
} from "@/server/auth/session-token";

describe("session tokens", () => {
  it("round-trips a user id", async () => {
    const token = await signSessionToken("user_123");
    await expect(verifySessionToken(token)).resolves.toBe("user_123");
  });

  it("round-trips the session version used for revocation", async () => {
    const token = await signSessionToken("user_123", 7);
    await expect(verifySessionTokenClaims(token)).resolves.toEqual({
      userId: "user_123",
      sessionVersion: 7,
    });
  });

  it("rejects empty, malformed, and tampered tokens", async () => {
    await expect(verifySessionToken(null)).resolves.toBeNull();
    await expect(verifySessionToken("")).resolves.toBeNull();
    await expect(verifySessionToken("not-a-jwt")).resolves.toBeNull();

    const token = await signSessionToken("user_123");
    const tampered = `${token.slice(0, -3)}xyz`;
    await expect(verifySessionToken(tampered)).resolves.toBeNull();
  });

  it("refuses to sign or verify with the .env.example placeholder secret", async () => {
    const original = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "replace-me-with-openssl-rand-base64-32";

    try {
      await expect(signSessionToken("user_123")).rejects.toThrow(/AUTH_SECRET/);
      await expect(verifySessionToken("any-token")).resolves.toBeNull();
    } finally {
      process.env.AUTH_SECRET = original;
    }
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signSessionToken("user_123");
    const original = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "a-completely-different-secret-value-000000";

    try {
      await expect(verifySessionToken(token)).resolves.toBeNull();
    } finally {
      process.env.AUTH_SECRET = original;
    }
  });
});
