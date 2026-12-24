import { describe, expect, it } from "vitest";

import {
  isSafeButtonUrl,
  isValidCallbackData,
  isValidCallbackId,
  isValidChannelId,
  sanitizePlainText,
  truncateText,
} from "./validation";

describe("sanitizePlainText", () => {
  it("removes control, bidi, and zero-width characters but keeps normal text and newlines", () => {
    expect(sanitizePlainText("a\u0000b\u202ec\u200bd\ne\tf")).toBe("abcd\ne\tf");
  });

  it("normalizes CRLF and Unicode line separators", () => {
    expect(sanitizePlainText("a\r\nb\rc\u2028d")).toBe("a\nb\nc\nd");
  });

  it("replaces lone surrogate code units", () => {
    expect(sanitizePlainText("a\ud800b")).toBe("a\ufffdb");
  });
});

describe("truncateText", () => {
  it("keeps short text untouched and truncates long text without cutting a surrogate pair", () => {
    expect(truncateText("hello", 10)).toBe("hello");
    const result = truncateText(`a${"😀".repeat(10)}`, 10);
    expect(result.length).toBeLessThanOrEqual(10);
    expect(result.isWellFormed()).toBe(true);
    expect(result.endsWith("…")).toBe(true);
  });
});

describe("channel boundary validators", () => {
  it("accepts numeric Telegram chat ids, including negative group ids", () => {
    expect(isValidChannelId("777")).toBe(true);
    expect(isValidChannelId("-1001234567")).toBe(true);
    expect(isValidChannelId("not-a-chat")).toBe(false);
    expect(isValidChannelId("-")).toBe(false);
  });

  it("limits callback data to 64 UTF-8 bytes and rejects control characters", () => {
    expect(isValidCallbackData("menu:help")).toBe(true);
    expect(isValidCallbackData("")).toBe(false);
    expect(isValidCallbackData("a".repeat(64))).toBe(true);
    expect(isValidCallbackData("a".repeat(65))).toBe(false);
    expect(isValidCallbackData("a".repeat(22))).toBe(true);
    expect(isValidCallbackData("😀".repeat(17))).toBe(false);
    expect(isValidCallbackData("menu:help\u0000")).toBe(false);
    expect(isValidCallbackData("menu:help\n")).toBe(false);
  });

  it("limits callback ids and requires them to be clean", () => {
    expect(isValidCallbackId("cb-1")).toBe(true);
    expect(isValidCallbackId("")).toBe(false);
    expect(isValidCallbackId("x".repeat(129))).toBe(false);
    expect(isValidCallbackId("cb\u202e1")).toBe(false);
  });

  it("allows only credential-free http(s) button URLs", () => {
    expect(isSafeButtonUrl("https://example.com/recipe")).toBe(true);
    expect(isSafeButtonUrl("http://localhost:3000/")).toBe(true);
    expect(isSafeButtonUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeButtonUrl("tg://resolve?domain=savi")).toBe(false);
    expect(isSafeButtonUrl("data:text/html,<script>")).toBe(false);
    expect(isSafeButtonUrl("https://user:pass@example.com/")).toBe(false);
    expect(isSafeButtonUrl("https://example.com/\u202e")).toBe(false);
  });
});
