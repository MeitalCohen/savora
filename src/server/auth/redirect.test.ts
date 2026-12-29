import { describe, expect, it } from "vitest";

import { isOAuthResumePath, sanitizeNextPath } from "./redirect";

describe("sanitizeNextPath", () => {
  it("keeps internal deep links, including their query string", () => {
    expect(sanitizeNextPath("/recipes/cmxqsvkok00050voim7yxpxij")).toBe(
      "/recipes/cmxqsvkok00050voim7yxpxij",
    );
    expect(sanitizeNextPath("/?favorites=1")).toBe("/?favorites=1");
    expect(sanitizeNextPath("/import/abc?from=bot")).toBe("/import/abc?from=bot");
  });

  it("falls back to the library for anything that is not a path", () => {
    expect(sanitizeNextPath(undefined)).toBe("/");
    expect(sanitizeNextPath(null)).toBe("/");
    expect(sanitizeNextPath(42)).toBe("/");
    expect(sanitizeNextPath("")).toBe("/");
    expect(sanitizeNextPath("recipes/abc")).toBe("/");
  });

  it("rejects open redirects", () => {
    expect(sanitizeNextPath("https://evil.example/recipes")).toBe("/");
    expect(sanitizeNextPath("//evil.example")).toBe("/");
    expect(sanitizeNextPath("/\\evil.example")).toBe("/");
    expect(sanitizeNextPath("/recipes\\..\\evil")).toBe("/");
  });

  it("strips control characters and never loops back to /login", () => {
    expect(sanitizeNextPath("/recipes/a\nb")).toBe("/");
    expect(sanitizeNextPath("/login")).toBe("/");
    expect(sanitizeNextPath("/login?next=%2Frecipes%2Fx")).toBe("/");
    expect(sanitizeNextPath("/login/anything")).toBe("/");
  });
});

describe("isOAuthResumePath", () => {
  it("matches only the MCP OAuth resume endpoint", () => {
    expect(isOAuthResumePath("/api/mcp-auth/oauth/resume?state=abc")).toBe(true);
    expect(isOAuthResumePath("/api/mcp-auth/oauth/resume")).toBe(true);
    expect(isOAuthResumePath("/api/mcp-auth/oauth/consent?state=abc")).toBe(false);
    expect(isOAuthResumePath("/recipes/abc")).toBe(false);
  });
});
