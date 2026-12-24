import { beforeEach, describe, expect, it } from "vitest";

import {
  MAX_GLOBAL_LOGIN_ATTEMPTS,
  clearLoginFailures,
  loginRateLimitSizeForTests,
  releaseGlobalLoginAttempt,
  resetLoginRateLimitForTests,
  reserveGlobalLoginAttempt,
  reserveLoginAttempt,
} from "@/server/auth/login-limiter";

describe("login limiter", () => {
  beforeEach(() => {
    resetLoginRateLimitForTests();
  });

  it("allows attempts until the threshold is reached, then blocks", () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(reserveLoginAttempt("meital").allowed).toBe(true);
    }

    const blocked = reserveLoginAttempt("meital");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("tracks usernames independently", () => {
    for (let attempt = 0; attempt < 5; attempt += 1) reserveLoginAttempt("meital");
    expect(reserveLoginAttempt("meital").allowed).toBe(false);
    expect(reserveLoginAttempt("someone-else").allowed).toBe(true);
  });

  it("clears failures after a successful login", () => {
    for (let attempt = 0; attempt < 4; attempt += 1) reserveLoginAttempt("meital");
    clearLoginFailures("meital");
    expect(reserveLoginAttempt("meital").allowed).toBe(true);
  });

  it("bounds the username map when a key is rotated on every attempt", () => {
    for (let index = 0; index < 2_000; index += 1) {
      expect(reserveLoginAttempt(`rotating-user-${index}`).allowed).toBe(true);
    }
    expect(loginRateLimitSizeForTests().users).toBeLessThanOrEqual(1_000);
  });

  it("enforces a process-wide budget so rotating usernames cannot force unlimited work", () => {
    for (let attempt = 0; attempt < MAX_GLOBAL_LOGIN_ATTEMPTS; attempt += 1) {
      expect(reserveGlobalLoginAttempt().allowed).toBe(true);
    }
    expect(reserveGlobalLoginAttempt().allowed).toBe(false);

    // A successful login returns its slot: success is not a failure.
    releaseGlobalLoginAttempt();
    expect(reserveGlobalLoginAttempt().allowed).toBe(true);
  });
});
