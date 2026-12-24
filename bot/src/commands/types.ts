import type { LinkedBotChatDto } from "@/server/bot/links";

import type { BotSettings } from "../config";
import type { BotChannel, IncomingMessageEvent } from "../core/types";
import type { BotMessages } from "../i18n";

export type CommandContext = {
  event: IncomingMessageEvent;
  /** Arguments after the command, trimmed. */
  args: string;
  /** The chat's linked owner, or null when this chat has not linked yet. */
  chat: LinkedBotChatDto | null;
  config: BotSettings;
  messages: BotMessages;
  channel: BotChannel;
  now: Date;
  log: (message: string, error?: unknown) => void;
};

export type CommandHandler = (context: CommandContext) => Promise<void>;
