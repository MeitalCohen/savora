import type { BotChannel, OutgoingMessage } from "../../core/types";

import {
  TelegramApi,
  TelegramValidationError,
  type TelegramInlineKeyboardMarkup,
} from "./client";

export const TELEGRAM_CHANNEL_NAME = "telegram";

/** Wraps the Telegram API client as the channel-neutral `BotChannel`. */
export function createTelegramChannel(api: TelegramApi): BotChannel {
  return {
    name: TELEGRAM_CHANNEL_NAME,
    async sendMessage(chatId: string, message: OutgoingMessage): Promise<void> {
      await api.sendMessage(chatId, message.text, {
        replyMarkup: message.inlineKeyboard
          ? toReplyMarkup(message.inlineKeyboard)
          : undefined,
      });
    },
    async answerCallback(callbackId: string, text?: string): Promise<void> {
      await api.answerCallbackQuery(callbackId, text);
    },
  };
}

function toReplyMarkup(
  keyboard: NonNullable<OutgoingMessage["inlineKeyboard"]>,
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: keyboard.map((row) =>
      row.map((button) => {
        const hasUrl = button.url !== undefined;
        const hasCallbackData = button.callbackData !== undefined;
        if (hasUrl === hasCallbackData) {
          throw new TelegramValidationError(
            "inline button needs exactly one of callbackData or url",
          );
        }

        return hasUrl
          ? { text: button.text, url: button.url as string }
          : { text: button.text, callback_data: button.callbackData as string };
      }),
    ),
  };
}
