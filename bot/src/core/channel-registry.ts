import type { BotChannel } from "./types";

/**
 * The set of channels this bot process serves, keyed by `BotChannel.name` (the same string stored
 * on `BotChat.channel`). It lets channel-neutral code — most importantly the import-result
 * reconciler — deliver through the right adapter when Telegram and WhatsApp run side by side,
 * and lets a process ignore requests that belong to a channel it does not serve.
 */
export type ChannelRegistry = {
  /** Returns the adapter for a channel name, or null when this process does not serve it. */
  get(name: string): BotChannel | null;
  /** Channel names served by this process, in registration order. */
  names(): string[];
  /** All served adapters, in registration order. */
  all(): BotChannel[];
};

/** Builds a registry. Duplicate channel names are a configuration bug, so construction throws. */
export function createChannelRegistry(channels: readonly BotChannel[]): ChannelRegistry {
  const byName = new Map<string, BotChannel>();
  for (const channel of channels) {
    if (byName.has(channel.name)) {
      throw new Error(`Duplicate bot channel name: ${channel.name}`);
    }
    byName.set(channel.name, channel);
  }

  return {
    get(name) {
      return byName.get(name) ?? null;
    },
    names() {
      return [...byName.keys()];
    },
    all() {
      return [...byName.values()];
    },
  };
}

/** A registry for a single channel, used by flows that already know which channel they serve. */
export function createSingleChannelRegistry(channel: BotChannel): ChannelRegistry {
  return createChannelRegistry([channel]);
}
