import { describe, expect, it } from "vitest";

import { readBotConfig } from "./config";

const baseEnv: NodeJS.ProcessEnv = {
  TELEGRAM_BOT_TOKEN: "123:abc",
  APP_BASE_URL: "http://localhost:3000/",
  NODE_ENV: "test",
};

const webhookEnv: NodeJS.ProcessEnv = {
  ...baseEnv,
  BOT_TRANSPORT: "webhook",
  TELEGRAM_WEBHOOK_URL: "https://recipes.example.com/webhook",
  TELEGRAM_WEBHOOK_SECRET: "0123456789abcdef",
};

describe("readBotConfig", () => {
  it("defaults to polling and needs no webhook URL or secret", () => {
    const result = readBotConfig(baseEnv);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected valid config");
    expect(result.config).toMatchObject({
      transport: "polling",
      token: "123:abc",
      webhookUrl: "",
      webhookSecret: "",
      webhookPath: "/webhook",
      host: "127.0.0.1",
      port: 8081,
      locale: "he",
      appBaseUrl: "http://localhost:3000",
    });
  });

  it("parses a valid webhook environment", () => {
    const result = readBotConfig(webhookEnv);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected valid config");
    expect(result.config).toMatchObject({
      transport: "webhook",
      webhookUrl: "https://recipes.example.com/webhook",
      webhookSecret: "0123456789abcdef",
    });
  });

  it("lists every missing required variable", () => {
    const result = readBotConfig({ NODE_ENV: "test" });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected invalid config");
    expect(result.errors).toEqual(
      expect.arrayContaining(["TELEGRAM_BOT_TOKEN is required.", "APP_BASE_URL is required."]),
    );
    expect(result.errors.join("\n")).not.toContain("TELEGRAM_WEBHOOK_URL");
  });

  it("requires the webhook variables only in webhook mode", () => {
    const result = readBotConfig({ ...baseEnv, BOT_TRANSPORT: "webhook" });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected invalid config");
    expect(result.errors).toEqual(
      expect.arrayContaining([
        "TELEGRAM_WEBHOOK_URL is required when BOT_TRANSPORT=webhook.",
        "TELEGRAM_WEBHOOK_SECRET is required when BOT_TRANSPORT=webhook.",
      ]),
    );
  });

  it("rejects an unknown transport, bad locale, bad port, and bad app URL", () => {
    const result = readBotConfig({
      ...baseEnv,
      BOT_TRANSPORT: "carrier-pigeon",
      APP_BASE_URL: "not a url",
      BOT_LOCALE: "fr",
      BOT_PORT: "70000",
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected invalid config");
    const errors = result.errors.join("\n");
    expect(errors).toContain('BOT_TRANSPORT must be "polling" or "webhook"');
    expect(errors).toContain("APP_BASE_URL must be");
    expect(errors).toContain('BOT_LOCALE must be "he" or "en"');
    expect(errors).toContain("BOT_PORT must be");
  });

  it("rejects an http webhook URL and a weak secret in webhook mode", () => {
    const result = readBotConfig({
      ...webhookEnv,
      TELEGRAM_WEBHOOK_URL: "http://recipes.example.com/webhook",
      TELEGRAM_WEBHOOK_SECRET: "short",
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected invalid config");
    const errors = result.errors.join("\n");
    expect(errors).toContain("TELEGRAM_WEBHOOK_URL must use https://");
    expect(errors).toContain("TELEGRAM_WEBHOOK_SECRET must be");
  });

  it("accepts an English locale, custom paths/ports, and webhook mode", () => {
    const result = readBotConfig({
      ...webhookEnv,
      BOT_LOCALE: "en",
      BOT_PORT: "9000",
      BOT_WEBHOOK_PATH: "/telegram/webhook",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected valid config");
    expect(result.config.locale).toBe("en");
    expect(result.config.port).toBe(9000);
    expect(result.config.webhookPath).toBe("/telegram/webhook");
    expect(result.config.transport).toBe("webhook");
  });

  it("normalizes TELEGRAM_BOT_USERNAME and rejects invalid usernames", () => {
    const valid = readBotConfig({ ...baseEnv, TELEGRAM_BOT_USERNAME: "@Savi_Bot" });
    expect(valid.ok).toBe(true);
    if (!valid.ok) throw new Error("expected valid config");
    expect(valid.config.botUsername).toBe("savi_bot");

    const invalid = readBotConfig({ ...baseEnv, TELEGRAM_BOT_USERNAME: "bad name!" });
    expect(invalid.ok).toBe(false);
    if (invalid.ok) throw new Error("expected invalid config");
    expect(invalid.errors.join("\n")).toContain("TELEGRAM_BOT_USERNAME must be");
  });
});
