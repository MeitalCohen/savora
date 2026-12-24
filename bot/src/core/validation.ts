/**
 * Validation helpers for data crossing the channel boundary.
 *
 * Two directions are covered:
 * - Incoming: chat/message text and callback data delivered by Telegram (or a future channel) are
 *   untrusted input. Bound their size and strip invisible/control characters before routing or
 *   persisting them.
 * - Outgoing: message text and inline keyboards the bot sends. Text can contain content imported
 *   from arbitrary websites, so it is sanitized; structural fields (chat id, callback data, button
 *   URLs) are validated so the bot never sends unsafe or malformed payloads.
 *
 * The limits match Telegram Bot API limits; the helpers themselves are channel-neutral.
 */

/** Telegram's maximum text-message length (UTF-16 code units, same as `String.length`). */
export const MAX_INCOMING_TEXT_LENGTH = 4096;
/** Longest command argument the bot will act on (recipe name, link code, ...). */
export const MAX_COMMAND_ARGS_LENGTH = 256;
/** Telegram's `callback_data` limit, measured in UTF-8 bytes. */
export const MAX_CALLBACK_DATA_BYTES = 64;
/** Telegram's `callback_query_id`/`callbackId` is opaque; cap it defensively. */
export const MAX_CALLBACK_ID_LENGTH = 128;
/** Inline-button label cap (Telegram rejects overly long labels). */
export const MAX_BUTTON_TEXT_LENGTH = 128;
/** Longest URL accepted in an inline-button `url` field. */
export const MAX_BUTTON_URL_LENGTH = 2048;
/** Longest chat/user id accepted (Telegram ids are 64-bit signed integers). */
export const MAX_CHANNEL_ID_LENGTH = 20;

const C0_AND_C1_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
/**
 * Invisible formatting characters that can spoof what a user sees: bidi overrides/isolates,
 * explicit bidi marks, zero-width space, word joiner, and BOM. The ZWJ (U+200D) and variation
 * selectors are deliberately kept because emoji sequences rely on them.
 */
const BIDI_AND_ZERO_WIDTH = /[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

/**
 * Removes dangerous/invisible characters and normalizes line endings. Newlines and tabs are kept.
 * Lone UTF-16 surrogates are replaced with U+FFFD so `JSON.stringify` always emits valid UTF-8.
 */
export function sanitizePlainText(value: string): string {
  return value
    .toWellFormed()
    .replace(/\r\n?/g, "\n")
    .replace(BIDI_AND_ZERO_WIDTH, "")
    .replace(C0_AND_C1_CONTROLS, "")
    .replace(/[\u2028\u2029]/g, "\n");
}

/** True when `value` is unchanged by sanitization (no control, bidi, or broken surrogate data). */
export function isCleanText(value: string): boolean {
  return sanitizePlainText(value) === value;
}

/** Byte length as Telegram counts callback data. */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** Truncates to `maxLength` UTF-16 code units without cutting a surrogate pair, appending `…`. */
export function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  if (maxLength <= 0) return "";

  let cut = maxLength - 1;
  if (
    cut > 0 &&
    isHighSurrogate(value.charCodeAt(cut - 1)) &&
    isLowSurrogate(value.charCodeAt(cut))
  ) {
    cut -= 1;
  }
  return `${value.slice(0, cut)}…`;
}

/**
 * Telegram chat/user ids are numeric. Negative ids are groups/supergroups. Accepting only this
 * shape prevents arbitrary strings (or `[object Object]`) from being persisted as a chat binding.
 */
export function isValidChannelId(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_CHANNEL_ID_LENGTH + 1 &&
    /^-?\d{1,20}$/.test(value)
  );
}

/** Callback data must fit Telegram's 64-byte field and contain no control/invisible characters. */
export function isValidCallbackData(value: string): boolean {
  return (
    value.length > 0 &&
    utf8ByteLength(value) <= MAX_CALLBACK_DATA_BYTES &&
    isCleanText(value) &&
    !/[\n\t]/.test(value)
  );
}

/** Opaque channel callback id: non-empty, bounded, and free of control/invisible characters. */
export function isValidCallbackId(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_CALLBACK_ID_LENGTH &&
    isCleanText(value) &&
    !/[\n\t]/.test(value)
  );
}

/**
 * URLs the bot may put in a button: absolute http(s), under the import URL length cap, and
 * without embedded credentials. This blocks `javascript:`, `tg:`, `data:`, and similar schemes.
 */
export function isSafeButtonUrl(value: string): boolean {
  if (value.length === 0 || value.length > MAX_BUTTON_URL_LENGTH) return false;
  if (!isCleanText(value)) return false;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === ""
  );
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}
