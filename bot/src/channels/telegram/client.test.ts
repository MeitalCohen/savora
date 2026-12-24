import { describe, expect, it } from "vitest";

import {
  TelegramApi,
  TelegramApiError,
  TelegramValidationError,
  splitTelegramText,
} from "./client";

describe("splitTelegramText", () => {
  it("leaves a short message untouched", () => {
    expect(splitTelegramText("hello", 100)).toEqual(["hello"]);
  });

  it("splits long text into chunks within the limit", () => {
    const text = Array.from({ length: 20 }, (_, index) => `line ${index}`).join("\n");
    const chunks = splitTelegramText(text, 30);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(30);
    }
    expect(chunks.join("\n").replace(/\n+/g, "\n")).toBe(text);
  });

  it("does not split an emoji surrogate pair", () => {
    const chunks = splitTelegramText("a".repeat(9) + "😀" + "b".repeat(9), 10);
    expect(chunks.length).toBeGreaterThan(1);
    // No chunk should contain a lone surrogate.
    for (const chunk of chunks) {
      expect(chunk.isWellFormed()).toBe(true);
    }
  });
});

describe("TelegramApi", () => {
  it("posts sendMessage with plain text and disables link previews", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
    });

    await api.sendMessage("42", "hello");

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.telegram.org/bot123:test/sendMessage");
    expect(calls[0].body).toMatchObject({
      chat_id: "42",
      text: "hello",
      link_preview_options: { is_disabled: true },
    });
  });

  it("registers the tappable command menu with setMyCommands", async () => {
    let payload: Record<string, unknown> | null = null;
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (_input, init) => {
        payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      },
    });

    await api.setMyCommands([
      { command: "import", description: "Import a recipe from a link" },
    ]);

    expect(payload).toEqual({
      commands: [{ command: "import", description: "Import a recipe from a link" }],
    });
  });

  it("turns a Telegram ok:false response into a TelegramApiError", async () => {
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }), {
          status: 400,
        }),
    });

    await expect(api.sendMessage("42", "hello")).rejects.toBeInstanceOf(TelegramApiError);
  });

  it("validates chat ids and rejects empty or control-only messages before any network call", async () => {
    let calls = 0;
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
    });

    await expect(api.sendMessage("not-a-chat", "hello")).rejects.toBeInstanceOf(
      TelegramValidationError,
    );
    await expect(api.sendMessage("42", "\u0000\u200b\u202e")).rejects.toBeInstanceOf(
      TelegramValidationError,
    );
    expect(calls).toBe(0);
  });

  it("sanitizes control and invisible characters in outgoing text", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (_input, init) => {
        sent.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
    });

    await api.sendMessage("42", "hello\u0000\u202e\u200b world");

    expect(sent[0]?.text).toBe("hello world");
  });

  it("validates inline keyboard buttons before sending", async () => {
    let calls = 0;
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
    });

    const sendWith = (button: { text: string; callback_data?: string; url?: string }) =>
      api.sendMessage("42", "hello", {
        replyMarkup: { inline_keyboard: [[button]] },
      });

    await expect(
      sendWith({ text: "open", url: "javascript:alert(1)" }),
    ).rejects.toBeInstanceOf(TelegramValidationError);
    await expect(
      sendWith({ text: "open", callback_data: "a".repeat(65) }),
    ).rejects.toBeInstanceOf(TelegramValidationError);
    await expect(sendWith({ text: " " })).rejects.toBeInstanceOf(TelegramValidationError);
    await expect(
      sendWith({ text: "open", callback_data: "menu:help" }),
    ).resolves.toBeUndefined();
    expect(calls).toBe(1);
  });

  it("drops local URL buttons Telegram would reject but keeps callback buttons", async () => {
    const payloads: Array<Record<string, unknown>> = [];
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (_input, init) => {
        payloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
    });

    await api.sendMessage("42", "hello", {
      replyMarkup: {
        inline_keyboard: [
          [
            { text: "Open site", url: "http://localhost:3010/" },
            { text: "Home", callback_data: "menu:help" },
          ],
        ],
      },
    });

    expect(payloads).toHaveLength(1);
    expect(payloads[0].reply_markup).toEqual({
      inline_keyboard: [[{ text: "Home", callback_data: "menu:help" }]],
    });
  });

  it("retries once without URL buttons when Telegram rejects a button URL", async () => {
    const payloads: Array<Record<string, unknown>> = [];
    let calls = 0;
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (_input, init) => {
        calls += 1;
        payloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              ok: false,
              description:
                "Bad Request: inline keyboard button URL 'https://example.com/' is invalid: Wrong HTTP URL",
            }),
            { status: 400 },
          );
        }
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      },
    });

    await api.sendMessage("42", "hello", {
      replyMarkup: {
        inline_keyboard: [
          [
            { text: "Site", url: "https://example.com/" },
            { text: "Home", callback_data: "menu:help" },
          ],
        ],
      },
    });

    expect(calls).toBe(2);
    expect(payloads[0].reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: "Site", url: "https://example.com/" },
          { text: "Home", callback_data: "menu:help" },
        ],
      ],
    });
    expect(payloads[1].reply_markup).toEqual({
      inline_keyboard: [[{ text: "Home", callback_data: "menu:help" }]],
    });
  });

  it("sanitizes and truncates callback answer text and validates callback ids", async () => {
    const payloads: Array<Record<string, unknown>> = [];
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (_input, init) => {
        payloads.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      },
    });

    await api.answerCallbackQuery("cb-1", `ok\u0000${"a".repeat(250)}`);

    expect(payloads).toHaveLength(1);
    expect(String(payloads[0].text)).not.toContain("\u0000");
    expect(String(payloads[0].text).length).toBeLessThanOrEqual(200);

    await expect(api.answerCallbackQuery("", "ok")).rejects.toBeInstanceOf(
      TelegramValidationError,
    );
  });

  it("validates command menu names and descriptions", async () => {
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true, result: true }), { status: 200 }),
    });

    await expect(
      api.setMyCommands([{ command: "Bad Name", description: "x" }]),
    ).rejects.toBeInstanceOf(TelegramValidationError);
    await expect(
      api.setMyCommands([{ command: "help", description: "   " }]),
    ).rejects.toBeInstanceOf(TelegramValidationError);
  });

  it("polls getUpdates with offset and removes any webhook first", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (input, init) => {
        calls.push({
          url: String(input),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ ok: true, result: [] }), { status: 200 });
      },
    });

    await api.deleteWebhook();
    await api.getUpdates({ offset: 10, timeout: 30, allowedUpdates: ["message"] });

    expect(calls.map((call) => call.url.split("/").pop())).toEqual(["deleteWebhook", "getUpdates"]);
    expect(calls[0].body).toEqual({ drop_pending_updates: false });
    expect(calls[1].body).toEqual({
      offset: 10,
      timeout: 30,
      allowed_updates: ["message"],
    });
  });

  it("registers the webhook with the secret and update types", async () => {
    let payload: Record<string, unknown> | null = null;
    const api = new TelegramApi({
      token: "123:test",
      fetchImpl: async (_input, init) => {
        payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
      },
    });

    await api.setWebhook({
      url: "https://recipes.example.com/webhook",
      secretToken: "super-secret-token-123",
      allowedUpdates: ["message", "callback_query"],
    });

    expect(payload).toEqual({
      url: "https://recipes.example.com/webhook",
      secret_token: "super-secret-token-123",
      allowed_updates: ["message", "callback_query"],
    });
  });
});
