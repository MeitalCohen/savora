import type { BotChannel } from "./types";

/**
 * One message channel this bot process can run (Telegram, later WhatsApp, ...).
 *
 * A runtime owns everything channel-specific: its outbound adapter, inbound parsing, transport
 * (polling or an HTTP webhook server), and lifecycle. The host in `bot/src/index.ts` only knows
 * this interface, so channels are added/removed without touching routing or notification code,
 * and a failure to start one channel does not stop the others.
 */
export interface BotChannelRuntime {
  /** Channel key, e.g. `telegram`. Matches `BotChannel.name` and `BotChat.channel`. */
  readonly name: string;
  /** Outbound adapter used by the router and the import-result reconciler. */
  readonly channel: BotChannel;
  /** Starts the transport. Resolves once the channel is ready to receive/handle events. */
  start(): Promise<void>;
  /** Stops the transport and releases its HTTP server/timers. Safe to call twice. */
  stop(): Promise<void>;
}
