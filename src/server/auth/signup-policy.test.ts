import { afterEach, describe, expect, it } from "vitest";

import { isSignupEnabled } from "./signup-policy";

const previousValue = process.env.SIGNUP_ENABLED;

afterEach(() => {
  if (previousValue === undefined) {
    delete process.env.SIGNUP_ENABLED;
  } else {
    process.env.SIGNUP_ENABLED = previousValue;
  }
});

describe("isSignupEnabled", () => {
  it("is enabled by default", () => {
    delete process.env.SIGNUP_ENABLED;
    expect(isSignupEnabled()).toBe(true);
  });

  it.each(["false", "FALSE", "0", "no", "off"])("is disabled when SIGNUP_ENABLED=%s", (value) => {
    process.env.SIGNUP_ENABLED = value;
    expect(isSignupEnabled()).toBe(false);
  });

  it.each(["true", "1", "yes", "on", ""])("is enabled when SIGNUP_ENABLED=%s", (value) => {
    process.env.SIGNUP_ENABLED = value;
    expect(isSignupEnabled()).toBe(true);
  });
});
