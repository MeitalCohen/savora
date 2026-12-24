import type { IncomingEvent } from "../../core/types";
import {
  MAX_INCOMING_TEXT_LENGTH,
  isValidCallbackData,
  isValidCallbackId,
  sanitizePlainText,
  truncateText,
} from "../../core/validation";

type TelegramUser = {
  id?: number | string;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
};

type TelegramChat = {
  id?: number | string;
  type?: string;
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
};

type TelegramMessage = {
  message_id?: number;
  from?: TelegramUser;
  chat?: TelegramChat;
  text?: string;
};

type TelegramCallbackQuery = {
  id?: string;
  from?: TelegramUser;
  message?: TelegramMessage;
  data?: string;
};

type TelegramUpdate = {
  update_id?: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
};

/**
 * Translates the subset of Telegram updates this bot understands (text messages and inline
 * button callbacks) into channel-neutral events. Non-text messages become `unsupported` events so
 * the router can answer with a hint instead of silently dropping them; unrelated updates return
 * null and are acknowledged.
 *
 * This is the first security boundary: malformed ids, oversized text, control characters, and
 * invalid callback payloads are rejected or sanitized before they reach the router/database.
 */
export function parseTelegramUpdate(
  raw: unknown,
  channel: string = "telegram",
): IncomingEvent | null {
  if (!isRecord(raw)) return null;
  const update = raw as TelegramUpdate;
  const updateId =
    typeof update.update_id === "number" && Number.isSafeInteger(update.update_id)
      ? String(update.update_id)
      : null;

  if (update.callback_query) {
    const callback = update.callback_query;
    const from = callback.from;
    const fromId = toTelegramId(from?.id);
    if (!fromId || from?.is_bot || !callback.id) return null;

    const callbackId = typeof callback.id === "string" ? callback.id : "";
    if (!isValidCallbackId(callbackId)) return null;
    if (typeof callback.data !== "string" || !isValidCallbackData(callback.data)) return null;

    const chat = callback.message?.chat;
    const chatId = chat ? toTelegramId(chat.id) : fromId;
    if (!chatId) return null;

    const chatType = parseChatType(chat?.type);
    const user = pickUser(from, chat);
    const messageId = toTelegramId(callback.message?.message_id);

    return {
      type: "callback",
      channel,
      updateId,
      chatId,
      chatType,
      userId: fromId,
      callbackId,
      data: callback.data,
      displayName: user.displayName,
      username: user.username,
      messageId,
    };
  }

  if (update.message) {
    const message = update.message;
    const from = message.from;
    const fromId = toTelegramId(from?.id);
    const chatId = toTelegramId(message.chat?.id);
    if (!fromId || from?.is_bot || !chatId) return null;

    const chatType = parseChatType(message.chat?.type);
    const user = pickUser(from, message.chat);
    const chatTitle = chatType !== "private" ? cleanString(message.chat?.title, 128) || null : null;
    const messageId = toTelegramId(message.message_id);

    if (typeof message.text !== "string") {
      return {
        type: "unsupported",
        channel,
        updateId,
        chatId,
        chatType,
        userId: fromId,
        displayName: user.displayName,
        username: user.username,
        chatTitle,
        messageId,
      };
    }

    if (message.text.length > MAX_INCOMING_TEXT_LENGTH) return null;

    const text = sanitizePlainText(message.text);
    if (text.trim() === "") return null;

    return {
      type: "message",
      channel,
      updateId,
      chatId,
      chatType,
      userId: fromId,
      text,
      displayName: user.displayName,
      username: user.username,
      chatTitle,
      messageId,
    };
  }

  return null;
}

function toTelegramId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value === "string" && /^-?\d{1,20}$/.test(value)) return value;
  return null;
}

function parseChatType(value: unknown): string {
  if (typeof value !== "string") return "private";
  const cleaned = cleanString(value, 32).toLowerCase();
  return cleaned === "" ? "private" : cleaned;
}

function pickUser(user: TelegramUser | undefined, chat: TelegramChat | undefined): {
  displayName: string;
  username: string | null;
} {
  const fullName = [cleanString(user?.first_name, 64), cleanString(user?.last_name, 64)]
    .filter((part) => part !== "")
    .join(" ")
    .trim();
  const chatName = cleanString(chat?.title, 128);
  const userUsername = cleanString(user?.username, 32);
  const chatUsername = cleanString(chat?.username, 32);
  const displayName =
    fullName || chatName || userUsername || chatUsername || "Telegram user";

  return {
    displayName: truncateText(displayName, 128),
    username: userUsername === "" ? null : userUsername,
  };
}

function cleanString(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return truncateText(sanitizePlainText(value).trim(), maxLength);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
