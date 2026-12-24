# ADR 0005 — Telegram bot channel (webhook, shared services, link codes)

- **Status:** Accepted
- **Date:** 2026-12-16
- **Scope:** Phase 4 (Telegram channel): standalone bot process, webhook transport, account linking, import-result delivery, message formatting, extension seams for future channels and interactive flows
- **Supersedes nothing.** Extends [ADR 0002](0002-url-import-pipeline.md) and [ADR 0004](0004-shopping-list.md).

## Context

The brief calls for Telegram as an input channel. The import pipeline was built with that in mind:
`submitImport()` takes an `ownerId` and `inputChannel: "TELEGRAM"`, `processImportJob()` has an
atomic claim shared by every caller, and the import job is the durable queue. What was missing was
the channel itself.

The product requirements for this slice:

- A user sends a URL to a Telegram bot; the bot submits it to the app for import.
- When the import succeeds, the bot sends back the **whole recipe** and two links: the original URL
  (`source`) and the recipe page on the site.
- If the recipe is too long for one message, **the cooking steps are truncated**; ingredients and
  both links are always included.
- Telegram is first; WhatsApp may follow.
- Future messages/commands include interactive prompts such as "would you like to save it to the
  shopping list?".
- The bot must be a separate implementation folder and have separate documentation.

Installation decisions from the user: Telegram **webhook**, shared app services + database, a
one-time linking code generated from the website (deep-link flow), configurable bot language per
deployment, a standalone bot HTTP server, and a Docker Compose service plus npm scripts.

## Decisions

### D1 — The bot is a standalone process that shares the app's services and database

`bot/` runs a small Node HTTP server (`node:http`) and imports the app's existing modules through the
`@/` alias: `submitImport`, `processImportJob`, `getRecipe`, the owner-scoped domain services, and
Prisma. There is no internal HTTP API and no second copy of the import logic. The webhook server is
not a Next.js route, which keeps the bot self-contained and deployable behind its own port/proxy.

A small Telegram Bot API client is implemented with built-in `fetch` instead of adding a bot
framework. The surface used is `sendMessage`, `answerCallbackQuery`, `setWebhook`, and `getMe`; all
payloads are plain JSON and the token is never logged. This keeps the runtime dependency list
unchanged and the request/response handling testable with an injected fetch.

**Trade-off:** the bot process needs the app sources and `tsx` at runtime (the Docker image already
keeps both for the worker and seed). A future non-Node channel could instead call an API, but until
then the shared-service path is shorter and matches the existing channel seam.

### D2 — Linking is by short-lived, single-use code; chats are the authorization boundary

A signed-in website user opens `/settings/telegram` and clicks **connect**. The Server Action creates
a `BotLinkCode` (8 chars from a 32-char alphabet, 10-minute expiry, one active code per owner +
channel) and redirects to a page showing the code with a deep link
`https://t.me/<TELEGRAM_BOT_USERNAME>?start=<code>`. The bot redeems it with `/start <code>` or
`/link <code>`. Redemption is an atomic conditional update in a transaction and upserts a
`BotChat(channel, externalChatId → ownerId)`.

This replaces the earlier roadmap idea of a static environment allowlist: the single-user app has
one owner, and binding via a code means authorization is explicit, auditable, and ready for multiple
owners or channels without env changes. `BotChat` is unique on `(channel, externalChatId)` so a
reused chat rebinds to the newest owner. `/settings/telegram` lists linked chats and can disconnect
one (deleting the binding and cascading its pending requests).

Only **private chats** are processed. In a group, a leaked code could be redeemed by anyone, and a
public bot command surface is not needed for a personal library. Unlinked chats get a message with
the connect URL and cannot create import jobs.

### D3 — Delivery is a durable per-chat request with at-least-once semantics

Submitting an import creates an `ImportJob` (via `submitImport`) and a `BotImportRequest(chatId,
jobId, status)`. The bot then replies "importing…" and processes the job in the background with
`processImportJob`. The job pipeline's atomic claim means the bot, the recovery worker, and a retry
cannot run the same job twice.

When the job reaches `COMPLETED`, `FAILED`, or `BLOCKED`, the bot builds the result message and sends
it to the chat. `BotImportRequest` has four states:

- `PENDING` — waiting for the job result / a retry;
- `SENDING` — claimed by a delivery attempt;
- `SENT` — message delivered (`notifiedAt` set);
- `FAILED` — delivery attempts exhausted (or the chat no longer matches the job owner).

Claiming uses an atomic `PENDING → SENDING` `updateMany`, so the background path and the periodic
reconciler cannot double-send. On startup, any `SENDING` rows are returned to `PENDING` (one bot
process per database). The reconciler scans terminal jobs with pending requests every
`BOT_RECONCILE_INTERVAL_MS` (default 3 s); this covers worker-completed jobs, bot restarts, and
transient Telegram send failures. Failed sends are retried up to `BOT_NOTIFY_MAX_ATTEMPTS` (default
5), with `attempts`/`lastError` retained for inspection.

**Trade-off:** delivery is at-least-once, not exactly-once. A crash after Telegram accepted a send
but before `SENT` was written can duplicate the message on restart. The alternative (mark before
send) can lose messages; for this product a rare duplicate is preferable.

### D4 — The success message keeps ingredients and both links; only steps are shortened

Telegram caps a message at 4,096 characters. The formatter uses 4,000 as the effective limit. Its
content priorities are:

1. title, description, times/servings/difficulty when known, and a draft warning for
   `DRAFT`/`NEEDS_REVIEW`;
2. **all ingredients**, using the same `formatIngredientAmount` rules as the site (original wording
   preserved; optional/notes/low-confidence markers);
3. **both links**: `source` = `ImportJob.submittedUrl` (the URL the user sent), and the recipe page
   `APP_BASE_URL/recipes/<id>`;
4. cooking steps (duration/temperature/step notes included);
5. recipe notes.

The full message is sent when it fits. Otherwise steps are reduced at whole-step boundaries with a
localized "instructions were shortened — full method at the site link" notice. If even that does not
fit, optional description/meta/notes are dropped before ingredients; as a last resort the ingredient
list itself is shortened with a notice. Links are reserved before steps. Steps are **truncated**, not
split into several messages: that matches the user's requested message shape and avoids multi-part
message ordering/rate concerns. The recipe on the site is always the full source of truth.

The bot's own labels (`BOT_LOCALE=he|en`) and error messages are localized dictionaries in
`bot/src/i18n/`. Recipe content stays in the language it was imported in; the app's Hebrew i18n
dictionary is not reused for bot labels.

### D5 — Extension seams are built now; interactive flows are not exposed yet

The core is channel-neutral:

- `IncomingMessageEvent` / `IncomingCallbackEvent` and `BotChannel` (`sendMessage`,
  `answerCallback`) are the channel contract. The Telegram adapter translates updates and Bot API
  calls; a future WhatsApp adapter translates its own payloads.
- A **command registry** (`bot/src/commands/index.ts`) is checked before URL extraction; unknown
  commands fall back to help.
- A **callback registry** (`bot/src/core/callbacks.ts`, wired in `bot/src/callbacks/index.ts`) routes
  inline-button data by prefix (e.g. `shopping:add:<recipeId>`) and answers unknown actions.
  `OutgoingMessage` already supports an `inlineKeyboard` (callback data or URLs), and the Telegram
  adapter maps it.
- `BotSession` (`stateJson` + optional expiry, with helpers in `bot/src/core/session.ts`) provides
  per-chat state for multi-step prompts without future migrations.

The shopping-list flow is now registered: recipe messages carry a `recipe:shopping:<id>` button and
the `/shopping <name>` recipe command both call the owner-scoped
`addRecipeToCurrentShoppingListForBot` service, which merges into the current list and creates it
on demand.

### D6 — Webhook transport, config, and deployment

The bot listens on `BOT_HOST:BOT_PORT` (default `0.0.0.0:8081`) and accepts `POST` on
`BOT_WEBHOOK_PATH` (default `/webhook`). `GET /healthz` is the container health probe. The webhook
requires `X-Telegram-Bot-Api-Secret-Token` equal to `TELEGRAM_WEBHOOK_SECRET` using
`timingSafeEqual`, and caps request bodies at 1 MiB. Unsupported updates return 200 and are ignored;
unhandled handler/DB failures return 500 so Telegram retries.

On startup the bot calls `setWebhook` with `TELEGRAM_WEBHOOK_URL`, the secret, and
`allowed_updates: ["message", "callback_query"]`, and retries every 60 s until registration succeeds.
The webhook itself must be publicly reachable over HTTPS; the bot's HTTP port is expected to be
fronted by a reverse proxy or tunnel (the docs include a Caddy example). Compose adds a `bot` service
using the same image and `savora-data` volume, depending on the app being healthy so migrations have
run; the published host port is `${BOT_PORT:-8081}:8081`. Local runs use `npm run bot` (or
`npm run bot:dev`).

Environment additions (`.env.example`): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`,
`TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_WEBHOOK_URL`, `BOT_HOST`, `BOT_PORT`, `BOT_WEBHOOK_PATH`,
`BOT_LOCALE`, and optional `BOT_RECONCILE_INTERVAL_MS` / `BOT_NOTIFY_MAX_ATTEMPTS`.

**Trade-off:** webhook + public HTTPS is more operational work than long polling, but it was the
selected mode. A standalone endpoint means one more public route to protect; the secret header, body
cap, private-chat gate, and link-code authorization limit its surface.

## Consequences

- A URL sent to the Telegram bot follows exactly the same import pipeline and produces the same
  `NEEDS_REVIEW` draft as the website; the draft remains editable/approvable only on the site.
- Import results are durable across bot restarts and worker completion. Duplicate messages are
  possible only in the narrow crash window described in D3.
- The bot's message shape is deterministic and testable without Telegram: URL extraction, command
  parsing, message building/truncation, Telegram update parsing, webhook handling, link codes, and
  notification delivery all have unit/integration tests.
- Future channels can reuse the core, renderer, command/callback registries, and notification queue.
  Adding WhatsApp requires a channel adapter + webhook parser, a connect page for that channel, and an
  `InputChannel` enum update (until then the mapping falls back to `OTHER`).
- Known gaps, deliberately left for later: no media/photo captions or Telegram `text_link` entity URL
  extraction, private chats only, no in-bot editing, no duplicate-import detection, no per-user
  rate limiting, and a single bot instance per database.
- The main [bot documentation](../bot/README.md) and [Telegram setup guide](../bot/telegram-setup.md)
  are separate from the app docs as requested.
