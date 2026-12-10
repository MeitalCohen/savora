import { beforeEach, describe, expect, it } from "vitest";

import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
  resetLoginRateLimitForTests,
} from "@/server/auth/login-limiter";

describe("login limiter", () => {
  beforeEach(() => {
    resetLoginRateLimitForTests();
  });

  it("allows attempts until the threshold is reached", () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(checkLoginRateLimit("meital").allowed).toBe(true);
      recordLoginFailure("meital");
    }

    const blocked = checkLoginRateLimit("meital");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("tracks keys independently", () => {
    for (let attempt = 0; attempt < 5; attempt += 1) recordLoginFailure("meital");
    expect(checkLoginRateLimit("meital").allowed).toBe(false);
    expect(checkLoginRateLimit("someone-else").allowed).toBe(true);
  });

  it("clears failures after a successful login", () => {
    for (let attempt = 0; attempt < 4; attempt += 1) recordLoginFailure("meital");
    clearLoginFailures("meital");
    expect(checkLoginRateLimit("meital").allowed).toBe(true);
  });
});
