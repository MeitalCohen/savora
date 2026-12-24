import { redeemLinkCode } from "@/server/bot/links";

import type { BotSettings } from "../config";
import type { BotChannel } from "../core/types";
import { buildConnectUrl, type BotMessages } from "../i18n";

export type RedeemCodeInput = {
  channel: BotChannel;
  chatId: string;
  displayName: string;
  username: string | null;
  code: string;
  messages: BotMessages;
  config: BotSettings;
  now?: Date;
};

/** Redeems `/start <code>` / `/link <code>` and replies with success or a localized reason. */
export async function redeemCodeAndNotify(input: RedeemCodeInput): Promise<boolean> {
  const connectUrl = buildConnectUrl(input.config.appBaseUrl, input.channel.name);
  const result = await redeemLinkCode({
    channel: input.channel.name,
    code: input.code,
    externalChatId: input.chatId,
    displayName: input.displayName,
    username: input.username,
    now: input.now,
  });

  if (result.ok) {
    await input.channel.sendMessage(input.chatId, { text: input.messages.linkSuccess });
    return true;
  }

  const text =
    result.reason === "expired"
      ? input.messages.linkExpired(connectUrl)
      : result.reason === "used"
        ? input.messages.linkUsed(connectUrl)
        : input.messages.linkInvalid(connectUrl);

  await input.channel.sendMessage(input.chatId, { text });
  return false;
}

export async function sendUnlinkedMessage(input: {
  channel: BotChannel;
  chatId: string;
  messages: BotMessages;
  config: BotSettings;
}): Promise<void> {
  const connectUrl = buildConnectUrl(input.config.appBaseUrl, input.channel.name);
  await input.channel.sendMessage(input.chatId, {
    text: input.messages.unlinked(connectUrl),
  });
}
