import { afterEach, describe, expect, it } from "vitest";

import { authenticateBotHeaders, readBotToken } from "./auth";

const ENV_KEY = "BOT_API_TOKEN";
const original = process.env[ENV_KEY];
const TOKEN = "test-bot-token-0123456789abcdef";

afterEach(() => {
  if (original === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = original;
});

describe("readBotToken", () => {
  it("reads a Bearer token, case-insensitively", () => {
    expect(readBotToken(new Headers({ authorization: `Bearer ${TOKEN}` }))).toBe(TOKEN);
    expect(readBotToken(new Headers({ authorization: `bearer   ${TOKEN}  ` }))).toBe(TOKEN);
  });

  it("falls back to X-Bot-Token and returns null when neither is present", () => {
    expect(readBotToken(new Headers({ "x-bot-token": TOKEN }))).toBe(TOKEN);
    expect(readBotToken(new Headers())).toBeNull();
    expect(readBotToken(new Headers({ authorization: "Basic abc" }))).toBeNull();
  });
});

describe("authenticateBotHeaders", () => {
  it("fails closed when the token is not configured", () => {
    delete process.env[ENV_KEY];
    const result = authenticateBotHeaders(new Headers({ authorization: `Bearer ${TOKEN}` }));
    expect(result).toMatchObject({ ok: false, code: "BOT_API_NOT_CONFIGURED" });

    process.env[ENV_KEY] = "too-short";
    expect(authenticateBotHeaders(new Headers({ authorization: "Bearer too-short" }))).toMatchObject({
      ok: false,
      code: "BOT_API_NOT_CONFIGURED",
    });
  });

  it("treats the .env.example placeholder as not configured", () => {
    const placeholder = "replace-me-with-openssl-rand-base64-32";
    process.env[ENV_KEY] = placeholder;

    expect(
      authenticateBotHeaders(new Headers({ authorization: `Bearer ${placeholder}` })),
    ).toMatchObject({ ok: false, code: "BOT_API_NOT_CONFIGURED" });
  });

  it("rejects a missing or wrong token when configured", () => {
    process.env[ENV_KEY] = TOKEN;

    expect(authenticateBotHeaders(new Headers())).toMatchObject({
      ok: false,
      code: "UNAUTHORIZED",
    });
    expect(
      authenticateBotHeaders(new Headers({ authorization: "Bearer wrong-token-0123456789abcdef" })),
    ).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("accepts the configured token via Bearer or X-Bot-Token", () => {
    process.env[ENV_KEY] = TOKEN;

    expect(authenticateBotHeaders(new Headers({ authorization: `Bearer ${TOKEN}` }))).toEqual({
      ok: true,
    });
    expect(authenticateBotHeaders(new Headers({ "x-bot-token": TOKEN }))).toEqual({ ok: true });
  });
});
