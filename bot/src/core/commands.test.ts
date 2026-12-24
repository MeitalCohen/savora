import { describe, expect, it } from "vitest";

import { isCommandAddressedToBot, parseCommand } from "./commands";

describe("parseCommand", () => {
  it("parses a command with arguments (deep-link start payload)", () => {
    expect(parseCommand("/start abc123")).toEqual({
      name: "start",
      args: "abc123",
      mention: null,
    });
  });

  it("strips the bot mention and keeps multi-word args", () => {
    expect(parseCommand("/link@MyRecipeBot Code Here")).toEqual({
      name: "link",
      args: "Code Here",
      mention: "myrecipebot",
    });
  });

  it("returns empty args for a bare command", () => {
    expect(parseCommand("/help")).toEqual({ name: "help", args: "", mention: null });
  });

  it("returns null for plain text and URLs", () => {
    expect(parseCommand("https://example.com/recipe")).toBeNull();
    expect(parseCommand("hello /help")).toBeNull();
    expect(parseCommand("/")).toBeNull();
  });

  it("rejects commands or mentions longer than Telegram allows", () => {
    expect(parseCommand(`/${"a".repeat(33)}`)).toBeNull();
    expect(parseCommand(`/help@${"a".repeat(33)}`)).toBeNull();
  });

  it("strips invisible characters before matching", () => {
    expect(parseCommand("\u202e/help")).toEqual({
      name: "help",
      args: "",
      mention: null,
    });
  });
});

describe("isCommandAddressedToBot", () => {
  it("accepts unaddressed commands", () => {
    expect(isCommandAddressedToBot(null, undefined)).toBe(true);
    expect(isCommandAddressedToBot(null, "savibot")).toBe(true);
  });

  it("accepts only the configured bot username, case-insensitively", () => {
    expect(isCommandAddressedToBot("savibot", "SaviBot")).toBe(true);
    expect(isCommandAddressedToBot("otherbot", "savibot")).toBe(false);
  });

  it("fails closed for addressed commands when no username is configured", () => {
    expect(isCommandAddressedToBot("savibot", undefined)).toBe(false);
    expect(isCommandAddressedToBot("savibot", "")).toBe(false);
  });
});
