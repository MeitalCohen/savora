import type { BotLocale } from "../config";

import { en } from "./en";
import { he } from "./he";
import type { BotMessages } from "./types";

const DICTIONARIES: Record<BotLocale, BotMessages> = { he, en };

export function getBotMessages(locale: BotLocale): BotMessages {
  return DICTIONARIES[locale];
}

/** Website page where a signed-in user generates a link code for the given channel. */
export function buildConnectUrl(appBaseUrl: string, channel: string): string {
  const base = appBaseUrl.replace(/\/+$/, "");
  if (channel === "telegram") return `${base}/settings/telegram`;
  return `${base}/settings`;
}

export type { BotMessages };
