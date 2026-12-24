/**
 * Channel-neutral event and sending contracts. Telegram is the first adapter; a future WhatsApp
 * adapter translates its webhook payloads into these same events and implements `BotChannel`.
 */

type IncomingEventBase = {
  /** Channel key, e.g. `telegram`. */
  channel: string;
  /** Channel-native update id when available (useful for logging/dedupe later). */
  updateId: string | null;
};

export type IncomingMessageEvent = IncomingEventBase & {
  type: "message";
  chatId: string;
  /** `private`, `group`, ... — the router only accepts private chats for now. */
  chatType: string;
  userId: string;
  text: string;
  displayName: string;
  username: string | null;
  /** Group/supergroup title; null in a private chat. Used as the chat label when linking. */
  chatTitle: string | null;
  messageId: string | null;
};

export type IncomingCallbackEvent = IncomingEventBase & {
  type: "callback";
  chatId: string;
  chatType: string;
  userId: string;
  callbackId: string;
  data: string;
  displayName: string;
  username: string | null;
  messageId: string | null;
};

/**
 * A message the channel delivered but this bot cannot read (photo, sticker, voice, document, ...).
 * It is surfaced as an event so the router can answer with a useful hint instead of dropping it.
 */
export type IncomingUnsupportedEvent = IncomingEventBase & {
  type: "unsupported";
  chatId: string;
  chatType: string;
  userId: string;
  displayName: string;
  username: string | null;
  chatTitle: string | null;
  messageId: string | null;
};

export type IncomingEvent =
  | IncomingMessageEvent
  | IncomingCallbackEvent
  | IncomingUnsupportedEvent;

export type InlineKeyboardButton = {
  text: string;
  /** Sent back to the bot as a callback event. */
  callbackData?: string;
  /** Opens a URL when pressed (no callback event). */
  url?: string;
};

export type OutgoingMessage = {
  text: string;
  /** Rows of buttons; used by future interactive prompts (e.g. save-to-shopping-list). */
  inlineKeyboard?: InlineKeyboardButton[][];
};

export interface BotChannel {
  /** Channel key stored on `BotChat.channel`, e.g. `telegram`. */
  readonly name: string;
  sendMessage(chatId: string, message: OutgoingMessage): Promise<void>;
  /** Acknowledge a button press; no-op on channels without callback queries. */
  answerCallback(callbackId: string, text?: string): Promise<void>;
}
