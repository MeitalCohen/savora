import {
  MAX_BUTTON_TEXT_LENGTH,
  isSafeButtonUrl,
  isValidCallbackData,
  isValidCallbackId,
  isValidChannelId,
  sanitizePlainText,
  truncateText,
} from "../../core/validation";

export const TELEGRAM_API_ROOT = "https://api.telegram.org";
export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;
/** Telegram rejects inline keyboards with more than 100 buttons. */
export const TELEGRAM_MAX_INLINE_BUTTONS = 100;
/** `answerCallbackQuery.text` is limited to 200 characters. */
export const TELEGRAM_MAX_CALLBACK_ANSWER_LENGTH = 200;

export type FetchLike = typeof fetch;

export type TelegramApiOptions = {
  token: string;
  apiRoot?: string;
  fetchImpl?: FetchLike;
};

export type TelegramInlineKeyboardMarkup = {
  inline_keyboard: Array<
    Array<{
      text: string;
      callback_data?: string;
      url?: string;
    }>
  >;
};

export type TelegramBotCommand = {
  /** Command name without the leading slash. */
  command: string;
  description: string;
};

type TelegramApiResponse<T> =
  | { ok: true; result: T }
  | { ok: false; error_code?: number; description?: string };

export class TelegramApiError extends Error {
  readonly method: string;
  readonly status: number;
  readonly description: string;

  constructor(method: string, status: number, description: string) {
    super(`Telegram ${method} failed (${status}): ${description}`);
    this.name = "TelegramApiError";
    this.method = method;
    this.status = status;
    this.description = description;
  }
}

/** Raised before a network call when an outgoing payload fails bot-side validation. */
export class TelegramValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TelegramValidationError";
  }
}

/**
 * Minimal Telegram Bot API client over `fetch`.
 *
 * Only the methods the bot needs are wrapped; message text is plain (no parse mode) so recipe
 * content can never be broken by Telegram markup parsing. The token is only ever placed in the
 * request URL and is not included in error messages.
 */
export class TelegramApi {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: TelegramApiOptions) {
    const root = (options.apiRoot ?? TELEGRAM_API_ROOT).replace(/\/+$/, "");
    this.baseUrl = `${root}/bot${options.token}`;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async sendMessage(
    chatId: string,
    text: string,
    options: { replyMarkup?: TelegramInlineKeyboardMarkup } = {},
  ): Promise<void> {
    if (!isValidChannelId(chatId)) {
      throw new TelegramValidationError("sendMessage: chat id must be a numeric Telegram id");
    }

    const safeText = sanitizePlainText(text);
    if (safeText.trim() === "") {
      throw new TelegramValidationError("sendMessage: text must not be empty");
    }

    const replyMarkup = options.replyMarkup
      ? validateReplyMarkup(options.replyMarkup)
      : null;

    for (const chunk of splitTelegramText(safeText, TELEGRAM_MAX_MESSAGE_LENGTH)) {
      await this.sendMessageChunk(chatId, chunk, replyMarkup);
    }
  }

  /**
   * Sends one text chunk. If Telegram rejects a button URL we could not detect locally (for
   * example a host its validator refuses), retry once with only the callback buttons so the
   * message still reaches the user instead of wedging the update loop.
   */
  private async sendMessageChunk(
    chatId: string,
    text: string,
    replyMarkup: TelegramInlineKeyboardMarkup | null,
  ): Promise<void> {
    const payload = (markup: TelegramInlineKeyboardMarkup | null) => ({
      chat_id: chatId,
      text,
      link_preview_options: { is_disabled: true },
      ...(markup ? { reply_markup: markup } : {}),
    });

    try {
      await this.call("sendMessage", payload(replyMarkup));
    } catch (error) {
      if (!replyMarkup || !isInvalidInlineButtonUrlError(error)) throw error;
      await this.call("sendMessage", payload(stripUrlButtons(replyMarkup)));
    }
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    if (!isValidCallbackId(callbackQueryId)) {
      throw new TelegramValidationError("answerCallbackQuery: invalid callback query id");
    }

    const safeText = text
      ? truncateText(sanitizePlainText(text).trim(), TELEGRAM_MAX_CALLBACK_ANSWER_LENGTH)
      : "";

    await this.call("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(safeText !== "" ? { text: safeText } : {}),
    });
  }

  async setWebhook(input: {
    url: string;
    secretToken: string;
    allowedUpdates: string[];
  }): Promise<void> {
    await this.call("setWebhook", {
      url: input.url,
      secret_token: input.secretToken,
      allowed_updates: input.allowedUpdates,
    });
  }

  /** Removes any active webhook so `getUpdates` long polling can be used. */
  async deleteWebhook(): Promise<void> {
    await this.call("deleteWebhook", { drop_pending_updates: false });
  }

  async getUpdates(input: {
    offset?: number;
    timeout: number;
    allowedUpdates: string[];
    signal?: AbortSignal;
  }): Promise<unknown[]> {
    return this.call<unknown[]>(
      "getUpdates",
      {
        ...(input.offset !== undefined ? { offset: input.offset } : {}),
        timeout: input.timeout,
        allowed_updates: input.allowedUpdates,
      },
      { signal: input.signal },
    );
  }

  async getMe(): Promise<{ id: number; username?: string }> {
    return this.call<{ id: number; username?: string }>("getMe", {});
  }

  /** Sets the tappable command list shown in Telegram's `/` menu. */
  async setMyCommands(commands: TelegramBotCommand[]): Promise<void> {
    const validated = commands.map((entry) => {
      const command = sanitizePlainText(entry.command).trim();
      if (!/^[a-z0-9_]{1,32}$/.test(command)) {
        throw new TelegramValidationError(
          "setMyCommands: commands must be 1-32 lowercase letters, digits, or underscores",
        );
      }

      const description = truncateText(
        sanitizePlainText(entry.description).trim(),
        256,
      );
      if (description === "") {
        throw new TelegramValidationError("setMyCommands: description must not be empty");
      }

      return { command, description };
    });

    await this.call("setMyCommands", { commands: validated });
  }

  private async call<T>(
    method: string,
    payload: Record<string, unknown>,
    options: { signal?: AbortSignal } = {},
  ): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: options.signal,
    });

    let body: TelegramApiResponse<T> | null = null;
    try {
      body = (await response.json()) as TelegramApiResponse<T>;
    } catch {
      body = null;
    }

    if (!response.ok || !body || !body.ok) {
      const description =
        body && !body.ok && body.description
          ? body.description
          : `HTTP ${response.status}`;
      throw new TelegramApiError(method, response.status, description);
    }

    return body.result;
  }
}

/**
 * Splits plain text into Telegram-sized chunks at newline/space boundaries where possible.
 * Message limits are counted in UTF-16 code units, which is what `String.length` returns.
 */
export function splitTelegramText(
  text: string,
  limit: number = TELEGRAM_MAX_MESSAGE_LENGTH,
): string[] {
  if (text.length === 0) return [];
  if (text.length <= limit) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > limit) {
    let cut = remaining.lastIndexOf("\n", limit - 1);
    if (cut < Math.floor(limit / 2)) {
      const space = remaining.lastIndexOf(" ", limit - 1);
      if (space > cut) cut = space;
    }
    if (cut <= 0) cut = limit;

    // Never split a surrogate pair (emoji etc.) across two messages.
    if (
      cut < remaining.length &&
      isHighSurrogate(remaining.charCodeAt(cut - 1)) &&
      isLowSurrogate(remaining.charCodeAt(cut))
    ) {
      cut -= 1;
    }

    const chunk = remaining.slice(0, cut);
    if (chunk.length > 0) chunks.push(chunk);
    remaining = remaining.slice(cut).replace(/^\n+/, "");
  }

  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

function validateReplyMarkup(
  markup: TelegramInlineKeyboardMarkup,
): TelegramInlineKeyboardMarkup | null {
  if (!Array.isArray(markup.inline_keyboard) || markup.inline_keyboard.length === 0) {
    throw new TelegramValidationError("inline keyboard must have at least one row");
  }

  let totalButtons = 0;
  const rows: TelegramInlineKeyboardMarkup["inline_keyboard"] = [];

  for (const row of markup.inline_keyboard) {
    if (!Array.isArray(row) || row.length === 0) {
      throw new TelegramValidationError("inline keyboard rows must not be empty");
    }

    const buttons: TelegramInlineKeyboardMarkup["inline_keyboard"][number] = [];
    for (const button of row) {
      totalButtons += 1;
      if (totalButtons > TELEGRAM_MAX_INLINE_BUTTONS) {
        throw new TelegramValidationError(
          `inline keyboard cannot have more than ${TELEGRAM_MAX_INLINE_BUTTONS} buttons`,
        );
      }
      if (!button || typeof button !== "object") {
        throw new TelegramValidationError("inline keyboard button must be an object");
      }

      const text = truncateText(sanitizePlainText(button.text).trim(), MAX_BUTTON_TEXT_LENGTH);
      if (text === "") {
        throw new TelegramValidationError("inline keyboard button text must not be empty");
      }

      const hasUrl = button.url !== undefined;
      const hasCallbackData = button.callback_data !== undefined;
      if (hasUrl === hasCallbackData) {
        throw new TelegramValidationError(
          "inline keyboard button needs exactly one of url or callback_data",
        );
      }

      if (hasUrl) {
        if (typeof button.url !== "string" || !isSafeButtonUrl(button.url)) {
          throw new TelegramValidationError(
            "inline keyboard url must be an absolute http(s) URL without credentials",
          );
        }
        // Telegram refuses local/private hosts in button URLs (e.g. localhost during local dev).
        // Drop just that button instead of failing the whole message.
        if (!isTelegramUsableButtonUrl(button.url)) continue;
        buttons.push({ text, url: button.url });
        continue;
      }

      if (
        typeof button.callback_data !== "string" ||
        !isValidCallbackData(button.callback_data)
      ) {
        throw new TelegramValidationError(
          "inline keyboard callback_data must be 1-64 UTF-8 bytes with no control characters",
        );
      }
      buttons.push({ text, callback_data: button.callback_data });
    }

    if (buttons.length > 0) rows.push(buttons);
  }

  return rows.length > 0 ? { inline_keyboard: rows } : null;
}

/** True for URLs Telegram accepts in an inline-button `url` field. */
function isTelegramUsableButtonUrl(value: string): boolean {
  if (!isSafeButtonUrl(value)) return false;

  let host: string;
  try {
    host = new URL(value).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }

  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host === "::" || host === "::1" || host === "0:0:0:0:0:0:0:1") return false;
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain")
  ) {
    return false;
  }
  if (/^(127\.|10\.|169\.254\.|192\.168\.|0\.)/.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;

  return true;
}

function stripUrlButtons(
  markup: TelegramInlineKeyboardMarkup,
): TelegramInlineKeyboardMarkup | null {
  const rows = markup.inline_keyboard
    .map((row) => row.filter((button) => button.url === undefined))
    .filter((row) => row.length > 0);
  return rows.length > 0 ? { inline_keyboard: rows } : null;
}

function isInvalidInlineButtonUrlError(error: unknown): boolean {
  return (
    error instanceof TelegramApiError &&
    error.status === 400 &&
    /inline keyboard button url|button_url_invalid|wrong http url/i.test(error.description)
  );
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}
