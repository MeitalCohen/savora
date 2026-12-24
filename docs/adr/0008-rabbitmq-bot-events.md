# ADR 0008 — Publish bot import events over RabbitMQ

- **Status:** Accepted; supersedes the HTTP webhook subscription/delivery parts (D5–D6) of
  [ADR 0007](0007-bot-api-webhooks.md)
- **Date:** 2026-12-16
- **Scope:** bot API import notifications, RabbitMQ exchange/outbox, subscriber model
- **Builds on:** [ADR 0002](0002-url-import-pipeline.md), [ADR 0007](0007-bot-api-webhooks.md)

## Context

The bot API (ADR 0007) returned a recipe id immediately and used a site-managed HTTP webhook
subscription table with HMAC-signed POSTs and a delivery outbox. The owner has decided that the
webhook transport should be **RabbitMQ** instead of outbound HTTP, and wants only **bot API**
imports to notify subscribers (website and Telegram-bot imports must not).

This raises the questions the owner asked: is JWT possible/better for bots, what is missing for
subscriber registration, and what else is missing?

## Decisions

### D1 — RabbitMQ replace HTTP webhooks

The site publishes import results to a durable **topic exchange** (`RABBITMQ_EXCHANGE`, default
`savora.events`) with routing keys:

- `import.completed` — a recipe exists and `recipeId`/`recipeUrl` are usable;
- `import.failed` — the job failed or was blocked (`errorCode`/`errorMessage`, `recipeUrl: null`).

The exchange is asserted idempotently by the publisher. Messages are persistent, JSON, and carry
`messageId = jobId`, `type = routing key`, an `x-savora-event` header, and
`x-savora-schema-version: 1`. The payload includes `recipeId` for both events.

The app-side `BotWebhookSubscription`/`BotWebhookDelivery` tables and `/api/bots/webhooks` routes
are removed. There is no outbound HTTP webhook to configure.

### D2 — Only bot API imports publish

Only jobs submitted through `POST /api/bots/import` (`InputChannel.BOT`) get a `BotImportEvent`
outbox row and publish. Website and Telegram imports go through the same `submitImport` seam but do
not enqueue or publish. The channel is checked both when enqueueing and again at publish time.

### D3 — Subscriber registration is broker-side

The site keeps no subscriber list. A bot subscribes by declaring its own **durable queue** and
binding it to the exchange (typically `import.#`), preferably at startup before it submits imports.
RabbitMQ fans each event out to every bound queue. The site cannot persist an event for a queue that
does not exist; a durable queue with persistent messages holds events for an offline bot, and the
bot is responsible for acks, idempotency, and dead-lettering.

Consequences: "subscriber registration" is not missing for this design — it is intentionally a
RabbitMQ operation. If a product-level registry, provisioning API, or subscriber UI is wanted later,
that is a new feature, not a prerequisite for events.

### D4 — Durable outbox + publisher confirms + retries

A `BotImportEvent` row is created when a BOT import is submitted. The pipeline attempts to publish
when the job reaches `COMPLETED`, `FAILED`, or `BLOCKED`. Publishing waits for the broker's
**publisher confirm**; the row is marked `PUBLISHED` only after confirmation. Failures retry with
exponential backoff (30 s base, capped at 1 hour, 5 attempts, then `FAILED`). The worker retries due
rows and recovers stale `SENDING` claims after 2 minutes.

Delivery is at-least-once: a crash after publish but before marking `PUBLISHED` republishes.
Consumers dedupe on `jobId` + `event` (the message id is the job id). The app does not sign events
with HMAC; broker credentials/vhost/TLS protect the channel instead.

If `RABBITMQ_URL` is unset, no events are enqueued or published. The API still imports and saves
recipes; the owner simply gets no events. This keeps local development and tests usable without a
broker while making missing production configuration visible in `.env`/docs. When the URL is set
but the broker is temporarily down, the outbox retries.

### D5 — Deployment

RabbitMQ is a Compose service (`rabbitmq:4-management-alpine`) with its own volume and healthcheck;
app, worker, and the Telegram bot depend on it and receive a compose-only `RABBITMQ_URL` pointing at
the `rabbitmq` host. Host-side development uses `RABBITMQ_URL` with `localhost` from `.env.example`.
The management UI is published on port 15672 (overridable). Credentials come from
`RABBITMQ_DEFAULT_USER`/`RABBITMQ_DEFAULT_PASS`; use URL-safe characters because the compose
override embeds them in the URL, and use `amqps://` for a TLS broker.

### D6 — Authentication assessment (no change yet)

The API still uses one shared `BOT_API_TOKEN` bearer secret. Assessment:

- **Shared opaque token** is the simplest and is appropriate for the current single-user,
  server-to-server setup. It is easy to verify and rotate (rotate = all bots update), but it has no
  per-bot identity, scopes, or selective revocation.
- **JWT for bots is possible**, but a JWT is still a bearer credential. Two practical shapes:
  1. **Pre-issued long-lived JWT** (one per bot, signed by the site with HS256/ES256/EdDSA): adds
     claims (`sub` bot id, `scope`, maybe `userId`) and per-bot revocation only if you maintain a
     denylist or rotate keys. No refresh flow; operationally similar to an API key but with
     expiring-token ability.
  2. **Short-lived JWT from a token endpoint** (OAuth 2.0 client-credentials style): each bot has a
     client id/secret (or private key), exchanges it for a 5–15 minute JWT scoped to a user/bot;
     the site verifies signature, issuer, audience, expiry, and scope. This is the better model if
     multiple bots/users must be isolated. It requires a client registry, token endpoint, key
     rotation, and clock-skew handling.
- **Recommendation:** for one personal app with one or two trusted bots, keep the shared token and
  put the broker behind TLS/vhost credentials. If bots become independently deployed or users
  multiply, move to **per-bot API keys first** (hashed at rest, revocable) and then to the
  client-credentials short-lived JWT flow. Avoid long-lived site-minted JWTs without revocation;
  they do not buy much over an API key. If bots can be trusted with a signing key, they could mint
  their own JWTs, but that is a shared secret by another name and does not isolate bots.
- JWTs should carry at least `sub` (bot id), `iss`, `aud`, `exp`, and `scope`; prefer asymmetric
  signing (`ES256`/`EdDSA`) so verifiers do not hold the minting key. Use `jose` (already a
  dependency for session tokens) if/when implemented.

## Consequences

- The site no longer needs subscriber rows, HTTP callback URLs, HMAC secrets, or delivery retries
  per subscriber. RabbitMQ owns fan-out and queue durability.
- Bots must be provisioned with broker credentials and must bind their queues. There is no app-side
  registration API to call.
- Website and Telegram imports produce no events; this is enforced and tested.
- Remaining gaps are documented in [`docs/bot/api.md`](../bot/api.md): shared token/per-bot auth,
  subscriber tooling/UI, explicit list selection, owner-scoped fetch, user identity for new bots,
  and broker-level DLQ/ops conventions.
