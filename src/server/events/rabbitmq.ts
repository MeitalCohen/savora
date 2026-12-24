import * as amqp from "amqplib";
import type { ChannelModel, ConfirmChannel } from "amqplib";

import { readRabbitMqConfig, type RabbitMqConfig } from "./config";

/**
 * RabbitMQ publisher for bot import events.
 *
 * One lazily-created connection + confirm channel is reused by the process. Publishing waits for
 * a broker confirm, so the outbox can mark the event PUBLISHED only after RabbitMQ has taken
 * responsibility for the persistent message. A confirm timeout/nack resets the connection and
 * leaves the outbox row for a retry (at-least-once delivery).
 */

export type BotEventMessage = {
  /** Routing key, e.g. `import.completed` or `import.failed`. */
  routingKey: string;
  /** Stable id (the import job id) used by subscribers for dedupe. */
  messageId: string;
  payload: unknown;
  headers?: Record<string, unknown>;
};

export type BotEventPublisher = {
  publish(message: BotEventMessage): Promise<void>;
  close(): Promise<void>;
};

const CONNECT_TIMEOUT_MS = 5_000;
const CONFIRM_TIMEOUT_MS = 5_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

class RabbitMqEventPublisher implements BotEventPublisher {
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private connecting: Promise<ConfirmChannel> | null = null;

  constructor(private readonly config: RabbitMqConfig) {}

  private async getChannel(): Promise<ConfirmChannel> {
    if (this.channel) return this.channel;
    if (!this.connecting) {
      this.connecting = this.openChannel().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  private async openChannel(): Promise<ConfirmChannel> {
    const connectionPromise = amqp.connect(this.config.url);
    let connection: ChannelModel;
    try {
      connection = await withTimeout(connectionPromise, CONNECT_TIMEOUT_MS, "RabbitMQ connect");
    } catch (error) {
      // A timed-out connect may still resolve later; make sure it does not leak.
      connectionPromise
        .then((late) => late.close())
        .catch(() => {
          // already failed/timed out
        });
      throw error;
    }

    connection.on("error", () => this.discard(connection));
    connection.on("close", () => this.discard(connection));

    try {
      const channel = await withTimeout(
        connection.createConfirmChannel(),
        CONNECT_TIMEOUT_MS,
        "RabbitMQ confirm channel",
      );
      channel.on("error", () => this.discard(connection));
      channel.on("close", () => this.discard(connection));

      await withTimeout(
        channel.assertExchange(this.config.exchange, "topic", { durable: true }),
        CONNECT_TIMEOUT_MS,
        "RabbitMQ exchange assertion",
      );

      this.connection = connection;
      this.channel = channel;
      return channel;
    } catch (error) {
      await connection.close().catch(() => {
        // best effort
      });
      throw error;
    }
  }

  private discard(connection: ChannelModel): void {
    if (this.connection !== connection) return;
    this.connection = null;
    this.channel = null;
    void connection.close().catch(() => {
      // already closed
    });
  }

  private reset(): void {
    const connection = this.connection;
    this.connection = null;
    this.channel = null;
    if (connection) {
      void connection.close().catch(() => {
        // already closed
      });
    }
  }

  async publish(message: BotEventMessage): Promise<void> {
    const channel = await this.getChannel();
    const body = Buffer.from(JSON.stringify(message.payload), "utf8");

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          this.reset();
          reject(new Error("RabbitMQ publish confirmation timed out"));
        }, CONFIRM_TIMEOUT_MS);

        const done = (error: unknown): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error);
          else resolve();
        };

        try {
          channel.publish(
            this.config.exchange,
            message.routingKey,
            body,
            {
              contentType: "application/json",
              contentEncoding: "utf8",
              persistent: true,
              messageId: message.messageId,
              type: message.routingKey,
              timestamp: Math.floor(Date.now() / 1000),
              appId: "savora",
              headers: {
                "x-savora-schema-version": 1,
                ...message.headers,
              },
            },
            (error) => done(error),
          );
        } catch (error) {
          done(error);
        }
      });
    } catch (error) {
      this.reset();
      throw error;
    }
  }

  async close(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    this.channel = null;
    if (connection) {
      await connection.close().catch(() => {
        // already closed
      });
    }
  }
}

let sharedPublisher: { key: string; publisher: RabbitMqEventPublisher } | null = null;

/** Returns the process-wide publisher, creating/replacing it when the config changes. */
export function getRabbitMqEventPublisher(): BotEventPublisher {
  const config = readRabbitMqConfig();
  if (!config) throw new Error("RabbitMQ is not configured (set RABBITMQ_URL).");

  const key = `${config.url}|${config.exchange}`;
  if (!sharedPublisher || sharedPublisher.key !== key) {
    if (sharedPublisher) void sharedPublisher.publisher.close();
    sharedPublisher = { key, publisher: new RabbitMqEventPublisher(config) };
  }
  return sharedPublisher.publisher;
}

/** Graceful shutdown helper (worker/tests); the Next.js app lets the connection idle. */
export async function closeRabbitMqEventPublisher(): Promise<void> {
  const current = sharedPublisher;
  sharedPublisher = null;
  if (current) await current.publisher.close();
}
