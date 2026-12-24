# ADR 0006 — Polling by default; chat-level shared accounts (groups)

- **Status:** Accepted
- **Date:** 2026-12-16
- **Scope:** Telegram transport default, chat authorization model, group/supergroup support
- **Supersedes parts of:** [ADR 0005](0005-telegram-bot.md) (D2 private-chats-only and D6 webhook default). Extends [ADR 0002](0002-url-import-pipeline.md).

## Context

ADR 0005 shipped a standalone bot HTTP webhook and limited it to private chats. Two follow-up needs
changed the balance:

1. The user wants to use the bot now without committing to a public HTTPS endpoint/tunnel. Webhook
   mode should remain available later, but it should not be required to get started.
2. The user plans two users and, separately, shared accounts: a Telegram group of three people
   should use one Savora account, while another chat should use a different account.

## Decisions

### D1 — Long polling is the default; webhook mode stays as an opt-in

`BOT_TRANSPORT` defaults to `polling`. The bot process calls Telegram `getUpdates` with a long-poll
timeout and feeds updates through the same channel-neutral router used by the webhook server. No
public URL, tunnel, reverse proxy, or published bot port is required.

Details:

- Before polling starts, the bot calls `deleteWebhook` (retrying until success) so a previously
  configured webhook cannot conflict with `getUpdates`.
- The update offset advances only after the handler succeeds; a failed handler retries the same
  update. `getUpdates` failures log and retry after a delay.
- `BOT_TRANSPORT=webhook` keeps the existing standalone HTTP server (`BOT_HOST:BOT_PORT`,
  `BOT_WEBHOOK_PATH`, secret header, `setWebhook`) for when a public HTTPS endpoint is available.
  Switching is configuration-only: polling mode calls `deleteWebhook`, webhook mode calls
  `setWebhook`.
- A small `/healthz` HTTP server still runs in polling mode for the container health check; it has
  no webhook route. Docker Compose no longer publishes the bot port by default.
- Only one bot process may poll a given bot token (Telegram rejects concurrent polling). The same
  single-process constraint already applied to `SENDING` notification recovery.

**Trade-off:** polling is slightly less immediate than a webhook and needs a continuously running
process. For a personal/home-server bot it is operationally simpler and works behind NAT. Moving the
webhook route into the Next.js app (instead of a standalone bot server) is left for a later step.

### D2 — The authorization unit is the chat, not the Telegram user

`BotChat` is unique on `(channel, externalChatId)` and maps that chat to one `ownerId`. This is
already the schema shape from ADR 0005; the change is that group and supergroup chats are now
supported in addition to private chats.

Consequences:

- A Telegram **group of 3 linked to account A** uses A's Savora account. Every member can send recipe
  URLs and sees the result in the group.
- A **different group or private chat** is a different chat id and can be linked to account B. Each
  chat's imports, results, and library are that chat's owner's.
- The **same Telegram user** can be in multiple chats linked to different accounts (e.g. a private
  chat linked to their own library and a family group linked to a shared library).
- A link code (ADR 0005 D2) is generated from a signed-in website account and redeemed per chat. For
  a group, the code is sent with `/link <code>` inside the group; the deep link `?start=` only opens
  a private chat. The group title (not the redeeming member's name) is stored as the chat label.
- Codes remain single-use, 10-minute, and owner-scoped. Anyone who can send `/link <code>` before it
  is used can bind their chat to that owner, so codes must be shared only with the intended chat.
- Commands are processed in private, group, and supergroup chats. **Ordinary group chatter is
  ignored**; only explicit commands and messages containing a URL get a response. Group chats with
  no URL do not get the "unlinked" reply on every message.
- Channel posts remain unsupported. Telegram BotFather **privacy mode must be disabled** for the bot
  to receive ordinary group messages containing recipe URLs; commands work regardless.

**Trade-off:** a linked group shares one owner's library and all members can import. There is no
per-member Telegram identity or per-member library inside a group, by design. Revocation is by
removing the bot from the group and/or disconnecting the chat on `/settings/telegram`.

### D3 — Multi-user readiness

The app and bot are already owner-scoped, so the bot supports multiple owners without schema
changes: each chat links to an owner, and all reads/writes use that chat's `ownerId`. The app's seed
still creates one account; creating additional website accounts is an app/seed concern, not a bot
one. Users who should share a library simply link their chat(s) to the same owner.

## Consequences

- Default setup: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` (for the site deep link), and
  `APP_BASE_URL`; no public URL or reverse proxy. Webhook variables are required only when
  `BOT_TRANSPORT=webhook`.
- Groups work as shared accounts with the existing `BotChat`/`BotLinkCode`/`BotImportRequest`
  tables. No new migration is needed for this change.
- Tests cover polling offset/retry/abort behavior, group message parsing and routing, group linking
  labels, and separate chats mapping to separate owners.
- Known limits: one poller per token; group privacy-mode setup is a BotFather requirement; a group
  title change is only reflected on re-link; no per-member permissions inside a group.
