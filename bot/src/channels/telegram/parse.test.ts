import { describe, expect, it } from "vitest";

import { parseTelegramUpdate } from "./parse";

describe("parseTelegramUpdate", () => {
  it("parses a private text message", () => {
    const event = parseTelegramUpdate({
      update_id: 10,
      message: {
        message_id: 5,
        from: { id: 7, first_name: "Meital", last_name: "W", username: "meital" },
        chat: { id: 7, type: "private" },
        text: "/start abc123",
      },
    });

    expect(event).toEqual({
      type: "message",
      channel: "telegram",
      updateId: "10",
      chatId: "7",
      chatType: "private",
      userId: "7",
      text: "/start abc123",
      displayName: "Meital W",
      username: "meital",
      chatTitle: null,
      messageId: "5",
    });
  });

  it("parses a group message with the group title", () => {
    const event = parseTelegramUpdate({
      update_id: 12,
      message: {
        message_id: 7,
        from: { id: 7, first_name: "Meital", username: "meital" },
        chat: { id: -1001234567, type: "group", title: "המשפחה" },
        text: "https://example.com/recipe",
      },
    });

    expect(event).toMatchObject({
      type: "message",
      chatId: "-1001234567",
      chatType: "group",
      chatTitle: "המשפחה",
      displayName: "Meital",
      username: "meital",
    });
  });

  it("parses an inline-button callback query", () => {
    const event = parseTelegramUpdate({
      update_id: 11,
      callback_query: {
        id: "cb-1",
        from: { id: 7, first_name: "Meital", username: "meital" },
        data: "shopping:add:recipe-1",
        message: {
          message_id: 6,
          chat: { id: 7, type: "private" },
        },
      },
    });

    expect(event).toMatchObject({
      type: "callback",
      callbackId: "cb-1",
      chatId: "7",
      userId: "7",
      data: "shopping:add:recipe-1",
      displayName: "Meital",
      username: "meital",
    });
  });

  it("ignores bots and unrelated updates, and maps non-text messages to unsupported", () => {
    expect(
      parseTelegramUpdate({
        message: {
          from: { id: 7, is_bot: true },
          chat: { id: 7, type: "private" },
          text: "hi",
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        message: {
          from: { id: 7 },
          chat: { id: 7, type: "private" },
          photo: [{ file_id: "abc" }],
        },
      }),
    ).toMatchObject({
      type: "unsupported",
      chatId: "7",
      userId: "7",
      chatType: "private",
    });
    expect(parseTelegramUpdate({ edited_message: {} })).toBeNull();
    expect(parseTelegramUpdate(null)).toBeNull();
  });

  it("rejects malformed or oversized ids and text", () => {
    expect(
      parseTelegramUpdate({
        message: {
          from: { id: { evil: true } },
          chat: { id: 7, type: "private" },
          text: "hi",
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        message: {
          from: { id: 7 },
          chat: { id: "not-a-number", type: "private" },
          text: "hi",
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        message: {
          from: { id: 7 },
          chat: { id: 7, type: "private" },
          text: "a".repeat(4097),
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        message: {
          from: { id: 7 },
          chat: { id: 7, type: "private" },
          text: "\u0000\u200b\u202e",
        },
      }),
    ).toBeNull();
  });

  it("strips control and bidi characters from text and profile data", () => {
    const event = parseTelegramUpdate({
      update_id: 13,
      message: {
        message_id: 8,
        from: {
          id: 7,
          first_name: "Mei\u202etal",
          last_name: "\u0000W",
          username: "mei\u200btal",
        },
        chat: { id: 7, type: "private" },
        text: "/help\u0000\u202e",
      },
    });

    expect(event).toMatchObject({
      text: "/help",
      displayName: "Meital W",
      username: "meital",
    });
  });

  it("truncates oversized profile names instead of persisting unbounded values", () => {
    const event = parseTelegramUpdate({
      message: {
        from: { id: 7, first_name: "a".repeat(200) },
        chat: { id: 7, type: "private" },
        text: "hi",
      },
    });

    expect(event?.type).toBe("message");
    if (event?.type !== "message") throw new Error("expected message");
    expect(event.displayName.length).toBeLessThanOrEqual(128);
  });

  it("rejects invalid callback payloads and callback queries from bots", () => {
    expect(
      parseTelegramUpdate({
        callback_query: {
          id: "cb-1",
          from: { id: 7 },
          data: "a".repeat(65),
          message: { message_id: 6, chat: { id: 7, type: "private" } },
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        callback_query: {
          id: "cb-1",
          from: { id: 7, is_bot: true },
          data: "menu:help",
          message: { message_id: 6, chat: { id: 7, type: "private" } },
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        callback_query: {
          id: "cb-1",
          from: { id: 7 },
          data: "menu:help\u0000",
          message: { message_id: 6, chat: { id: 7, type: "private" } },
        },
      }),
    ).toBeNull();
    expect(
      parseTelegramUpdate({
        callback_query: {
          id: "",
          from: { id: 7 },
          data: "menu:help",
          message: { message_id: 6, chat: { id: 7, type: "private" } },
        },
      }),
    ).toBeNull();
  });
});
