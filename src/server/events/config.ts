/**
 * RabbitMQ configuration for bot import events.
 *
 * The site publishes to a durable topic exchange; subscribers (bots) declare their own queues and
 * bind them to routing keys such as `import.completed` / `import.failed`. The site keeps no
 * subscriber list.
 */

export const RABBITMQ_URL_ENV = "RABBITMQ_URL";
export const RABBITMQ_EXCHANGE_ENV = "RABBITMQ_EXCHANGE";
export const DEFAULT_RABBITMQ_EXCHANGE = "savora.events";

export type RabbitMqConfig = {
  url: string;
  exchange: string;
};

/** Minimal environment shape so tests can pass partial objects. */
export type EnvLike = Record<string, string | undefined>;

/** True when a RabbitMQ URL is set (the URL itself is validated when connecting). */
export function isRabbitMqConfigured(env: EnvLike = process.env): boolean {
  return (env[RABBITMQ_URL_ENV] ?? "").trim() !== "";
}

/**
 * Returns the connection config, or null when RABBITMQ_URL is not set. Throws for a set but
 * unusable URL so the outbox surfaces a clear error instead of silently dropping events.
 */
export function readRabbitMqConfig(env: EnvLike = process.env): RabbitMqConfig | null {
  const url = (env[RABBITMQ_URL_ENV] ?? "").trim();
  if (url === "") return null;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("RABBITMQ_URL is not a valid URL.");
  }
  if (parsed.protocol !== "amqp:" && parsed.protocol !== "amqps:") {
    throw new Error("RABBITMQ_URL must use amqp:// or amqps://.");
  }

  const exchange =
    (env[RABBITMQ_EXCHANGE_ENV] ?? "").trim() || DEFAULT_RABBITMQ_EXCHANGE;

  return { url, exchange };
}
