# Savi ↔ Savora separation roadmap

**Status:** Phase 1 is implemented (PostgreSQL everywhere, Netlify + Supabase config, and a
worker/Savi-only Docker Compose file). Phases 2–5 are still planning; the simple shared-database
integration remains the default until Phase 3 is explicitly enabled. See
[NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md) for the deployment steps.

**Goal:** move Savora to **Netlify + Supabase Postgres**, run Savi as its own always-on service, and
later remove Savi's direct access to Savora's database without changing behaviour for the user.

This document separates what is needed for the **first working deployment** from what makes the
integration *architecturally* separate. Phase 0/1 is intentionally simple; Phases 2–5 are the
“right way” path.

---

## Current state (Phase 0)

Savi is a standalone process, but not an independently integrated service:

- Savi imports Savora's TypeScript services directly (`submitImport`, `processImportJob`,
  `getRecipe`) and uses the same Prisma database (`src/server/db.ts`).
- Account binding is a shared `BotChat` row: a Savora user creates a `BotLinkCode` on
  `/settings/telegram`, and Savi redeems it with `/start <code>` or `/link <code>`.
- Savi processes imports inline and delivers results through `BotImportRequest` + a periodic
  reconciler. It does not consume Savora events.
- Savora's `/api/bots/*` HTTP API and RabbitMQ events are for **external** bots. Savi does not call
  them and does not read `BOT_API_TOKEN`.
- Savora's `GET /api/bots/recipes/:id` and import-status lookup were originally not owner-scoped;
  the shared API token is a single global secret.

Consequences:

- Savi needs the database credentials.
- Savi and Savora must deploy in lockstep when schema or service signatures change.
- There is no service-to-service authentication between them because they share a trust boundary.

---

## Target end state

```text
Telegram ⇄ Savi (always-on Node service) ──────────┐
                                                     ├── HTTP /api/bots/* + events
Savora Next.js (Netlify Functions) ─────────────────┤
                                                     └── Supabase Postgres
Worker (always-on Node service) ───────────────────────┘

Browser → Savora (Netlify) → Supabase Postgres
External bots → Savora /api/bots/* (per-bot credential) → events over RabbitMQ or Postgres queue
```

- Savora owns the database, domain rules, and account records.
- Savi owns Telegram transport, chat UX, and delivery to chats.
- Savi authenticates as a **bot client**; it does not use the human session cookie.
- Savora identifies the owner from the bot credential + explicit user/chat binding, not from an
  unchecked `userId` supplied by an arbitrary caller.

---

## Phases

| Phase | Outcome | Runtime change | Needed now? |
| --- | --- | --- | --- |
| 0 | Simple shared-database mode works | Current code | **Yes — keep** |
| 1 | Savora on Netlify + Supabase; Savi/worker on a persistent host | Database provider + deployment only | **Yes — first deployment** |
| 2 | Savora bot API is complete and secure enough for Savi | Additive API/credential work | No — prepare behind defaults |
| 3 | Savi runs in API mode, no database access | Savi code/config switch | No — later |
| 4 | Events/webhooks decided and implemented for the chosen transport | Broker/queue work | No — only when push is needed |
| 5 | Legacy shared token and shared-DB path removed | Cleanup | No — after Phase 3 is stable |

---

## Phase 1 — First working deployment (simple, still shared DB)

**Status: implemented.** The items below (Postgres provider/adapter/migrations, Supabase connection
config, Netlify build config, the worker/Savi-only Compose host, and optional RabbitMQ) are in the
repository. The optional SQLite → Postgres data migration is the remaining piece if old local data
must be preserved.

Goal: **make it work** with minimum architectural change.

1. **Move the database to Supabase Postgres** — done
   - Prisma `datasource.provider` is `postgresql`; `@prisma/adapter-pg` + `pg` are used.
   - The baseline migration and indexes are Postgres; OAuth tables are in the committed migrations.
   - SQLite assumptions were removed from `DATABASE_URL`, Docker, backups, tests, and docs.
   - The “never invent data” and ownership constraints remain in the same Prisma models.

2. **Connection configuration**
   - Netlify functions use Supabase's **transaction pooler** URL.
   - Migrations and the long-lived Savi/worker processes use the direct/session connection.
   - Keep connection pools small; Netlify functions share a finite database connection budget.
   - Add both URLs to Netlify environment variables and to the bot/worker host environment.

3. **Deploy Savora on Netlify**
   - Deploy the Next.js app; do not use the local filesystem for persistence.
   - Keep `APP_BASE_URL`, auth secrets, import settings, and bot API secrets in Netlify env vars.
   - Run `prisma migrate deploy` from CI or the worker/startup path, not from every function.

4. **Keep Savi and the worker always-on**
   - Netlify Functions are request-scoped; they cannot run the current polling loop or the
     continuous worker loop.
   - Run `bot/src/index.ts` and `scripts/worker.ts` on a persistent service (Fly.io, Railway,
     Render, a small VPS, etc.). Savi can stay on Telegram long polling; webhook mode is optional.
   - This phase still lets Savi use Supabase Postgres directly through Prisma. That is the
     intentional simple mode.

5. **Keep RabbitMQ optional**
   - Savi does not use RabbitMQ.
   - If no external bots need import events, do not deploy RabbitMQ in the first version. The
     `BotImportRequest` reconciler remains Savi's delivery mechanism.

6. **Acceptance for Phase 1**
   - Website login works on Netlify.
   - Manual recipe creation/editing and web URL import work.
   - Savi imports a URL in a private chat and in a linked group chat.
   - Link codes still bind `BotChat.ownerId` correctly.
   - The worker recovers a killed import and purges expired trash.
   - Data survives a Netlify redeploy.
   - No local file path is required in production.

**Rollback:** keep a consistent backup of the previous deployment database before switching; the
Postgres migration is a hosting change, not a bot-API cutover.

---

## Phase 2 — Make Savora's bot API complete (prepared, not used by Savi)

These are the missing pieces for an API-only Savi. They can be built and tested while Savi keeps
its current direct path.

1. **Account/chat endpoints**
   - `POST /api/bots/chats` — redeem a website link code and bind `(channel, externalChatId)` to
     the owner. *(Prepared in this repo; see below.)*
   - `GET /api/bots/chats` — resolve a channel chat to its owner. *(Prepared in this repo.)*
   - Add disconnect/list/session endpoints only when a bot needs them over HTTP.
   - Keep the rule that the **website user chooses the owner** via the one-time link code; a bot
     must never choose an arbitrary owner.

2. **Owner-scoped data access**
   - Accept and enforce a user/owner binding on recipe, import-status, and shopping-list reads.
   - `GET /api/bots/recipes/:id` now accepts an optional `userId` (or `user_id`) and rejects a
     mismatch. Make it **required** in this phase.
   - Ensure a bot credential can only read/write data for users it is authorised for.

3. **Per-bot credentials**
   - Replace the single shared `BOT_API_TOKEN` with per-bot credentials: hashed at rest, named,
     scoped, revocable.
   - Start with opaque per-bot API keys; only add JWTs if bots need short-lived tokens.
   - Keep the environment token as a temporary legacy fallback during migration, then remove it.
   - Do not rely on a caller-supplied `userId` alone for authorization.

4. **API contract hardening**
   - Stable error codes; request validation; idempotency for import submission; basic rate limits
     or throttles where a bot token could be abused.
   - Document every endpoint and the event contract in `docs/bot/api.md`.
   - Add route/contract tests, including cross-owner access attempts and revoked credentials.

5. **Acceptance for Phase 2**
   - An external test bot can link a chat, submit an import for that chat's owner, fetch the
     result, and read only that owner's data using its own credential.
   - Savi still uses its current direct path; none of the new auth is required for production yet.
   - No endpoint relies on an unverified `userId` as the sole authorisation boundary.

---

## Phase 3 — Switch Savi to API mode (the actual separation)

Goal: Savi has **no database credentials** and talks only to Telegram + Savora's HTTP API (plus the
chosen event transport if push is enabled).

1. **Introduce an explicit integration mode**
   - Add `SAVI_INTEGRATION=direct|api`, defaulting to `direct`.
   - In `api` mode, require a Savora API base URL and a Savi bot credential; do not require
     `DATABASE_URL` in Savi at all.
   - Make the switch configuration-only and test both modes before changing production.

2. **Add a Savora API client to Savi**
   - Replace `submitImport` calls with `POST /api/bots/import` using the owner resolved from the
     chat binding.
   - Replace `getRecipe` calls with `GET /api/bots/recipes/:id?userId=...` (or an event payload).
   - Replace link redemption/chat lookup with the Phase 2 endpoints.
   - Keep Telegram transport and message rendering inside Savi.

3. **Decide how Savi learns an import finished**
   - **Simplest:** Savi polls the API for the pre-allocated recipe id until the recipe is ready or
     failed. This needs no broker and mirrors today's reconciler.
   - **Or:** consume the import event stream (Phase 4). Only choose this if push is required.
   - If polling, Savi still needs durable local state (job id → chat id) or it can keep one
     durable record per chat; a crash must not lose the reply. Do not rely on an in-memory map.

4. **Account binding in API mode**
   - Savi redeems the link code through the API, receives the owner binding, and stores (or looks
     up) `chat → ownerId` as needed.
   - Group chats keep the rule “one chat = one owner”.
   - The Savora website remains the only place that creates and disconnects bindings unless Savi
     gets explicit disconnect endpoints.

5. **Remove direct database usage from Savi**
   - Remove Prisma/service imports and `DATABASE_URL` from Savi's runtime environment.
   - Revoke Savi's database credentials after cutover.
   - Keep the shared code package if convenient, but Savi must not import Savora's DB services.

6. **Acceptance for Phase 3**
   - Savi starts with no `DATABASE_URL`.
   - Private chat, linked group, link code, failed import, and successful import all work.
   - Restarting Savi mid-import still delivers the result once (at-least-once is acceptable with
     an idempotent chat send strategy).
   - A Savora API error is surfaced honestly to the user; it is not retried forever.

**Rollback:** set `SAVI_INTEGRATION=direct` and restore the DB env; keep this path available until
API mode has run for a full trial period.

---

## Phase 4 — Events/webhooks (only if push is needed)

Today Savora publishes RabbitMQ events only for imports submitted through `POST /api/bots/import`
(`InputChannel.BOT`); Savi's Telegram imports are `InputChannel.TELEGRAM` and produce none.

Choose one transport deliberately:

| Option | Fit | Work |
| --- | --- | --- |
| API polling from Savi | Personal, single bot, simplest | No broker; add polling/reconciler in Savi |
| RabbitMQ (`savora.events`) | Already implemented, external bots need fan-out | Savi consumer, durable queue, ack/dedupe |
| Supabase Postgres outbox/pgmq | Keeps infra in Supabase | New queue/consumer implementation |
| Signed HTTP webhooks | External bots that cannot use a broker | Reintroduce subscription + delivery outbox + HMAC; ADR 0007’s webhook design was superseded |

If RabbitMQ is used by Savi:

- Declare a durable Savi queue and bind it to `savora.events` with `import.#`.
- Ack only after handling; make handling idempotent on `jobId + event`.
- Add a dead-letter/retry strategy for poison messages.
- Because events carry `ownerId` but not a Telegram `chatId`, Savi must keep a durable
  `jobId → chatId` mapping (or Savora must add an explicit correlation field for a bot request).
- If Savi imports through the API, those imports already use `InputChannel.BOT` and publish
  events. Do **not** publish Telegram-channel events unless a consumer actually needs them.

There is no Savora→Savi HTTP webhook today. Keep it that way unless a concrete requirement
demands HTTP push; RabbitMQ or API polling is less work and already fits the existing code.

---

## Phase 5 — Cleanup and hardening

- Remove the legacy shared `BOT_API_TOKEN` fallback once all bots use per-bot credentials.
- Remove shared-database access from Savi and rotate/revoke its old credentials.
- Remove the direct-only code path when API mode is stable.
- Revisit multi-bot/multi-user isolation, audit logs, and event history if the product grows.
- Update ADRs with the final decision; ADR 0007’s webhook subscription design and ADR 0008’s
  RabbitMQ design should reflect what is actually deployed.

---

## Prepared now but deliberately unused

These pieces are in the repository but Savi does **not** call them yet. They are additive and
leave Phase 0/1 behaviour unchanged:

- `POST /api/bots/chats` — redeem a link code and bind a chat through the bot API.
- `GET /api/bots/chats` — resolve a channel chat to its owner through the bot API.
- `GET /api/bots/recipes/:id?userId=...` (also `user_id`) — optional owner check; existing callers
  that omit it keep working until Phase 2 makes it required.
- The existing `GET /api/bots/recipes/:id` import-status path accepts the same optional owner
  scope.

They still use the existing `BOT_API_TOKEN`. Do not point Savi at them until Phase 3; do not treat
the shared token as the final credential model.

---

## Explicitly not prepared yet

- Per-bot credential issuance, storage, scopes, and revocation.
- Chat disconnect/list APIs and a bot-facing session API.
- A Savi API client and `SAVI_INTEGRATION=api` code path.
- A Savi event consumer or polling reconciler over HTTP.
- A Savi-side durable chat/job store that does not use Savora's database.
- Any Savora→Savi webhook subscription/delivery implementation.
- A SQLite → Postgres data migration script for existing local data.

---

## Definition of done for “separated the right way”

1. Savi runs with no database credentials and no direct imports of Savora's services.
2. Every Savi action goes through a documented Savora API authenticated by a per-bot credential.
3. Savora enforces owner access for every recipe/import/shopping operation.
4. Link-code ownership is created only by the website, redeemed through the API, and binding is
   auditable.
5. Import completion is delivered through one chosen mechanism with explicit retry/idempotency
   behaviour.
6. Savora runs on Netlify + Supabase; Savi and the worker run on persistent services and survive
   restarts.
7. Tests cover authentication, cross-owner access denial, link-code lifecycle, and the
   Savi↔Savora contract.

---

## Open decisions

- **Bot credential shape:** opaque per-bot keys first (recommended) vs JWTs.
- **Event transport:** polling vs RabbitMQ vs Supabase queue vs signed HTTP webhooks.
- **Savi job/chat state:** local durable store vs Savora-side API record/event correlation.
- **Worker hosting:** persistent service (recommended) vs scheduled function compromise.
- **Multi-user/group model:** keep one chat → one owner, or add invitations/per-chat permissions.
- **Existing data:** is the local SQLite data worth migrating to Supabase, or start fresh?

## Related docs

- [Bot architecture and behaviour](bot/README.md)
- [Bot HTTP API](bot/api.md)
- [Telegram setup](bot/telegram-setup.md)
- [ADR 0005 — Telegram bot](adr/0005-telegram-bot.md)
- [ADR 0007 — Bot API and webhooks (historical webhook design)](adr/0007-bot-api-webhooks.md)
- [ADR 0008 — RabbitMQ bot events](adr/0008-rabbitmq-bot-events.md)
