# ADR 0007 — Bot HTTP API and import webhooks

- **Status:** Accepted; HTTP webhook subscription/delivery (D5–D6) superseded by
  [ADR 0008](0008-rabbitmq-bot-events.md) (RabbitMQ bot events)
- **Date:** 2026-12-16
- **Scope:** `/api/bots/*`, pre-allocated recipe ids, bot event delivery
- **Builds on:** [ADR 0001](0001-initial-architecture.md), [ADR 0002](0002-url-import-pipeline.md), [ADR 0005](0005-telegram-bot.md)

## Context

The owner wants external bots to use the recipe site over HTTP instead of sharing its database or
using a particular messaging channel. The requested surface is:

1. **Import** a URL for a user and get back the recipe id immediately, before extraction has run.
2. **Fetch a recipe by id**, including a link to where it came from and a link to the recipe page.
3. **Add a recipe to the shopping list**: use the user's current list, creating one if absent,
   otherwise merge into it using the recipe's ingredients.
4. **Alert subscribers** when the import finishes, with the recipe id.

The request deliberately left some contracts open. This ADR records the choices made so they can
be revisited explicitly:

- how bots authenticate;
- how a bot subscribes a callback URL (originally; now RabbitMQ queues — see ADR 0008);
- which id is returned while the recipe does not exist yet;
- what "the current shopping list" means now that users can have several;
- what happens when an import fails.

## Decisions

### D1 — Shared bearer token (`BOT_API_TOKEN`), fail closed

Every `/api/bots/*` request must present `Authorization: Bearer <token>` (or `X-Bot-Token`). The
token is compared in constant time; if it is missing or shorter than 24 characters the API answers
503 instead of allowing unauthenticated access. `userId` in request bodies is trusted because the
caller is a server holding this secret. Fetching a recipe by id is not owner-scoped for the same
reason.

This is intentionally simple for a single-user app. If several bots or users must be isolated,
replace it with per-bot tokens and scope fetch/shopping-list requests by the authenticated owner.

### D2 — The recipe id is pre-allocated as the import job id

`ImportJob.id` is a cuid. The pipeline now creates the recipe with `id = ImportJob.id`, so the id
the API returns before extraction is the real recipe id once the draft is saved. No placeholder
recipe is created, and a failed import does not leave an empty recipe behind.

`POST /api/bots/import` returns `202 { recipeId, status: "queued" }` and schedules the existing
pipeline with `after()`; the existing worker still recovers the job if the process dies. Fetching
the id while the job is `QUEUED`/`RUNNING` returns `202 { recipeId, status }`. After a failed or
blocked import it returns 404 plus the import error, alongside the failure webhook.

Existing website/Telegram imports also get `recipe.id = job.id`; nothing in the site depended on a
different id shape.

### D3 — Three bot operations, thin routes over existing services

- `POST /api/bots/import` — validates the user and URL through `submitImport`, stores the job with
  `inputChannel = BOT`, returns immediately.
- `GET /api/bots/recipes/:id` — full recipe detail (`RecipeDetailDto`), `sources`, and
  `links: { origin, recipe }`; `recipe.recipeUrl` is `${APP_BASE_URL}/recipes/<id>`. `origin` is the
  earliest import job's `submittedUrl` for that recipe (the URL the user sent), falling back to the
  first `RecipeSource.sourceUrl`.
- `POST /api/bots/shopping-list` — `{ recipeId, userId }`; adds the recipe's ingredients to the
  user's current list using the existing dedupe service. The recipe must belong to the user and
  not be in the trash; otherwise 404.

The routes live in `src/app/api/bots/` and contain only HTTP/auth/validation; business logic is in
`src/server/bot-api/` and the existing recipe/shopping-list/import services.

### D4 — "Current shopping list" is the most recently changed list

With named lists, the bot API picks the owner's list with the latest `updatedAt` (the app bumps it
when items are added/cleared). If none exists, it creates one with the site's default date-based
Hebrew name (`רשימת קניות — 16 בדצמבר 2026`). The shared merge logic skips rows already present
(same recipe, ingredient, unit, amount) and reports `added`/`skipped`. A new empty list is removed
again if the recipe had no ingredients. Callers cannot yet choose a specific list by id.

### D5 — Webhook subscribers register over the API and are stored in the database

`POST /api/bots/webhooks` upserts a subscriber by URL with an optional HMAC secret (generated and
returned by the API when omitted), `GET` lists subscribers without secrets, and `DELETE
/api/bots/webhooks/:id` removes one. URLs must be valid `http(s)` and are treated as trusted
configuration (a bot may live on the LAN); the import URL SSRF policy is not applied to callback
URLs.

Subscriptions are snapshotted at import submission time: `submitImport` creates one
`BotWebhookDelivery` per active subscriber for the new job. A subscriber registered after an import
was submitted does not receive that import's alert. This makes the fan-out durable without
scanning every terminal job, at the cost of not supporting late subscriptions for in-flight jobs.

### D6 — Delivery is an outbox with signed POSTs, retries, and at-least-once semantics

The pipeline calls `dispatchImportWebhooks(jobId)` after it marks a job `COMPLETED`, `FAILED`, or
`BLOCKED` (best effort; delivery failures never fail the job). The payload is:

```json
{
  "event": "import.completed",
  "recipeId": "…",
  "jobId": "…",
  "status": "completed",
  "sourceUrl": "https://…",
  "ownerId": "…",
  "recipeUrl": "https://site/recipes/…",
  "jobUrl": "https://site/import/…",
  "errorCode": null,
  "errorMessage": null,
  "finishedAt": "2026-12-16T10:00:00.000Z"
}
```

Failures send `event: "import.failed"` with `status` `failed`/`blocked`, the same pre-allocated
`recipeId`, `recipeUrl: null`, and the error fields. Headers include
`X-Savora-Event`, `X-Savora-Delivery`, and
`X-Savora-Signature: sha256=<HMAC-SHA256(secret, raw body)>` (superseded by the RabbitMQ
event transport in [ADR 0008](0008-rabbitmq-bot-events.md)).

Deliveries are claimed with an atomic `PENDING -> SENDING` update, retried with exponential
backoff (30 s base, capped at 1 hour, 5 attempts) and marked `FAILED` after the cap. The worker
loop calls `processPendingImportWebhooks()` to retry due rows and requeue `SENDING` rows left by a
crash after 2 minutes. Delivery is **at-least-once**: receivers should dedupe by the delivery id
header. The API import's `after()` path usually delivers immediately; the worker is the durability
net and is already part of the Docker deployment.

## Consequences

- Bots can be decoupled from the database, including non-Telegram bots. The existing Telegram bot
  is unchanged and still uses shared services; it can move to the API later.
- The API returns before extraction; bots must handle 202/pending and use the webhook (or poll the
  recipe endpoint) for completion.
- Failure alerts are sent too, so bots can tell users why nothing was imported.
- Webhooks fire for every import job (website, Telegram bot, or API) because `submitImport` is the
  shared seam; subscribers receive them all. Filtering per subscriber/source is a future change.
- Webhook management has no website UI yet; it is API-only and protected by the same token.
- Missing pieces deliberately left for a follow-up: per-user/per-bot credentials, choosing a
  shopping list explicitly, subscriber event filters, a UI for subscribers, and an in-app way to
  view delivery failures (the worker log is the only place they surface today).
