# Savi — Savora Telegram bot

Savi is the Telegram bot for **Savora**. It is a **channel** in front of the recipe app. It accepts a
recipe URL in a chat, submits it through the same import service the website uses, and sends the
finished recipe back to the same chat.

- **Implemented today:** Telegram, via **long polling by default** (no public URL needed); webhook
  mode is available for deployments that can expose a public HTTPS URL.
- **Chat-level accounts:** a private chat or a group/supergroup is the authorization unit. A group of
  3 people can share one Savora account; another group or private chat can link to a
  different account. The same Telegram user can have different chats linked to different accounts.
- **Planned:** additional channels (WhatsApp) and interactive follow-ups such as "save this recipe
  to the shopping list?".
- **Meta Muse / WhatsApp:** Muse can call Savora's recipes-only MCP server at `/api/mcp` (OAuth 2.1
  sign-in or a personal token) instead of a native channel adapter ([docs/mcp.md](../mcp.md)). A
  native WhatsApp adapter for Savi remains future work.
- **Code:** [`bot/`](../../bot/) (standalone process), [`src/server/bot/`](../../src/server/bot/)
  (link codes, chats, website actions), [`src/app/api/bots/`](../../src/app/api/bots/) (HTTP API),
  and [`src/server/events/`](../../src/server/events/) (RabbitMQ publisher/outbox).
- **Setup / deployment:** [telegram-setup.md](telegram-setup.md).
- **HTTP API for external bots:** [api.md](api.md)
  ([ADR 0007](../adr/0007-bot-api-webhooks.md)). Bot API import results are published to RabbitMQ
  (`import.completed` / `import.failed`; [ADR 0008](../adr/0008-rabbitmq-bot-events.md)); external
  bots declare their own queues and bind to the exchange. The Telegram bot still uses the app's
  shared services directly; it does not call this API and does not consume RabbitMQ events.
- **Architecture decisions:** [ADR 0005](../adr/0005-telegram-bot.md) and
  [ADR 0006](../adr/0006-polling-and-shared-chats.md).
- **Separation roadmap:** [docs/ROADMAP_SAVI_SEPARATION.md](../ROADMAP_SAVI_SEPARATION.md) —
  first deploy Savi next to Savora with the shared database, then move it to the bot API/events.

## The flow

Default transport (polling):

```text
Website /settings/telegram            Telegram                           Bot process
──────────────────────────           ─────────                          ────────────
click "connect"                       user presses Start /               getUpdates (long poll)
  -> BotLinkCode (10 min, one use)     sends /link <code>                  │
  -> t.me/<bot>?start=<code>  ───────▶ /start <code> ──getUpdates───────▶ redeem code
                                                                           │
                                                                     BotChat (chat → owner)
                                                                           │
user/group sends a recipe URL ───────────────────────getUpdates────────▶ extract URL
                                                                           │
                                                          submitImport(inputChannel: TELEGRAM)
                                                                           │
                                                                       ImportJob
                                                                           │
                                                       processImportJob (bot) ── worker recovery
                                                                           │
                                                                    BotImportRequest
                                                                           │
                              ◀────────────  sendMessage  ─────────────  render recipe
```

`BOT_TRANSPORT=webhook` replaces `getUpdates` with the standalone HTTP webhook server (see
[telegram-setup.md](telegram-setup.md#optional-webhook-mode-later)); the rest of the flow is the same.

1. A signed-in website user generates a one-time link code on `/settings/telegram`.
2. `/start <code>` (the private-chat deep-link payload), or `/link <code>` sent in any linked chat
   (including a group), binds that **chat** to the signed-in owner (`BotChat`). The code expires after
   10 minutes and can be used once.
3. A message containing a single URL calls `submitImport({ ownerId, url, inputChannel: "TELEGRAM" })`
   from `src/server/import/service.ts`. The URL is validated by the existing URL guard; invalid URLs
   never create a job.
4. The bot records a durable `BotImportRequest(chatId, jobId)` and sends a short "importing…"
   acknowledgement.
5. The bot triggers `processImportJob(jobId)` itself for low latency. The existing worker still
   recovers jobs if the bot dies mid-import. Both use the pipeline's atomic claim, so a job is
   processed at most once.
6. When the job reaches a terminal status (`COMPLETED`, `FAILED`, or `BLOCKED`), the bot sends one
   result message to the chat and marks the request `SENT`.
7. A periodic reconciler (every `BOT_RECONCILE_INTERVAL_MS`, default 3 s) finds terminal jobs with
   `PENDING` requests. This covers a bot restart, a job finished by the worker, and a failed send.

### Why the notification table exists

`ImportJob` is the queue and the worker is crash recovery, but neither knows which chat asked for
the import. `BotImportRequest` is that durable link:

- the background path and the reconciler both claim with
  `UPDATE ... WHERE status = 'PENDING'` → `SENDING`, so they cannot double-send;
- a bot restart returns stuck `SENDING` rows to `PENDING` (there is one bot process per database);
- transient Telegram send failures are retried, up to `BOT_NOTIFY_MAX_ATTEMPTS` (default 5).

Delivery is **at-least-once**: a crash after Telegram accepted the message but before the request was
marked `SENT` can resend it.

## Commands and message behaviour

| Input | Behaviour |
| --- | --- |
| `/start` | Linked chat: the main menu. Unlinked chat: where to connect. |
| `/start <code>` | Redeems a website link code (private-chat deep-link path; can also be typed in a group). |
| `/link <code>` | Same as `/start <code>`; this is the way to link a group chat. |
| `/link` | Unlinked: how to get a code. Linked: the main menu. |
| `/help` | The main menu with a clear command overview and navigation buttons (or the connect instructions if unlinked). |
| `/import` | Sends a prompt asking for the recipe link. The same prompt is available from the menu's **Import recipe** button; the next URL message starts the import. |
| `/recipe <name>` (alias `/search <name>`) | Finds a recipe by title. One match sends the whole recipe with both links and navigation; several matches send a numbered list with a select button per recipe and wait for a choice. |
| `/done <name>` | Marks a recipe as cooked by recording a `SUCCESSFUL` cooking attempt. Uses the same single/ambiguous lookup flow as `/recipe`. |
| `/remove <name>` (alias `/delete <name>`) | Moves a recipe to the trash (reversible for 7 days on the site). Uses the same lookup flow. |
| Number or full name after a choice list | Selects the listed recipe and runs the pending action (view, done, or remove). The prompt expires after 10 minutes. |
| Unknown `/command` | Replies with a hint naming the unknown command and points to `/help`. |
| Non-text message (photo, sticker, voice, document…) | Private chat: explains that Savi only reads text and links. Groups: ignored to avoid noise. |
| One URL (with or without `https://`) | Starts an import. `www.facebook.com/...` and `facebook.com/...` are normalized to `https://`. |
| Several URLs | Replies "send one link at a time". |
| Text without a URL, private chat | Resolves a pending recipe choice; otherwise help for linked chats, or the connect message for unlinked chats. |
| Text without a URL, group chat | Resolves a pending recipe choice; otherwise ignored (Telegram can deliver all group chatter when privacy mode is off). |
| Anything in a channel post | Ignored. |

### Input and output validation

Everything crossing the Telegram boundary is validated in `bot/src/core/validation.ts` and at the
two edges (`channels/telegram/parse.ts` inbound, `channels/telegram/client.ts` outbound):

- **Incoming updates:** numeric chat/user ids, bounded/clean display names and chat titles, message
  text capped at 4,096 characters with control/bidi/zero-width characters stripped, and callback
  data capped at Telegram's 64-byte limit. Bots and malformed updates are ignored.
- **Commands:** names/usernames must match Telegram's 1-32 char shape; arguments are capped at 256
  characters (over-long commands get a specific "command too long" reply and are not executed;
  unknown commands name the command and point to `/help`); `/command@Bot`
  only runs when the mention matches `TELEGRAM_BOT_USERNAME` (addressed commands fail closed when
  it is unset); link codes must match the generated 8-character alphabet before any DB lookup;
  callback recipe ids are bounded and charset-checked.
- **Outgoing messages:** text and button labels are sanitized (control, bidi, zero-width, lone
  surrogates) and split to Telegram's limit; chat ids must be numeric; callback data must fit 64
  UTF-8 bytes; button URLs must be credential-free `http(s)` URLs; keyboards are capped at 100
  buttons; `answerCallbackQuery` text is capped at 200 characters; `setMyCommands` names and
  descriptions are validated. Invalid structural payloads throw `TelegramValidationError` before any
  network call.

The bot never uses Telegram `parse_mode`, so recipe content is always plain text and cannot inject
HTML/Markdown markup.

### Error replies

Every failure while handling a message, command, or button is caught by the router and answered
with a localized, context-specific message instead of silence or a bare "something went wrong":

- recipe lookups/actions → "I couldn't complete that recipe action..."
- import start → "I couldn't start importing that link..."
- link codes → "I couldn't check that link code..." with the connect URL
- button callbacks → both a callback toast and a durable chat message
- background import/render failures → a message with the import status URL
- unknown commands, over-long commands, non-text messages, unlinked button presses → their own hints

Telegram send failures themselves are logged (the same channel cannot deliver a reply when it is
down). The reconciler/retry path still marks permanently undeliverable import notifications `FAILED`.

### Recipe lookup semantics

The lookup is owner-scoped and searches recipe titles only, ignoring trashed and archived recipes.
Titles are compared case-insensitively with collapsed whitespace. **Exact title matches win over
partial matches**; if several recipes still match, the bot sends a numbered list with the Savora
recipe link and the original source URL for each entry. Replying with the number (for example `2`)
or with the full recipe name selects it. If the full name is shared by several recipes, the bot
asks for the number instead.

Viewing a recipe sends the same full message as an import result (ingredients, both links, steps,
notes) plus inline buttons to mark it done or remove it. "Done" records a successful cooking
attempt; "remove" moves the recipe to the trash, which the website can restore for 7 days. A
pending choice is per chat, expires after 10 minutes, and is replaced by a new command or URL.

### Main menu and navigation

`/help`, `/start`, and `/link` (when already linked) send one structured message that explains what
Savi can do, followed by inline navigation:

- **Import recipe** sends the "send me the recipe link" prompt with a "main menu" button.
- **Find recipe**, **Mark done**, and **Remove recipe** callbacks send the matching command hint
  (`/recipe <name>`, `/done <name>`, `/remove <name>`) with a "main menu" button to return.
- **Recipe library**, **Trash**, and **Link Telegram** buttons open the corresponding site pages.
- Choice lists, recipe details, and action confirmations all include a **main menu** button, and
  recipe details also include a **find recipe** button.
- Each choice-list entry has a button that runs the pending action for that recipe; typing the
  number or full name still works.

The recipe message uses icon-led sections for ingredients, links, instructions, and notes so the
information is easier to scan. The command menu text stays localized through `BOT_LOCALE`.

Savi also registers its command list with Telegram's `setMyCommands` at startup, so tapping the `/`
menu shows localized, tappable commands (`start`, `help`, `import`, `recipe`, `done`, `remove`,
`link`). BotFather's `/setcommands` is not required. Telegram buttons cannot insert arbitrary text
such as a URL placeholder into the message box; the closest behavior is a button that sends a
callback prompt (as **Import recipe** does) or a reply-keyboard button that sends a fixed command.
When a button callback needs a value (a recipe name or link), the user supplies it in the following
message.

The bot does **not** import links sent in an unlinked chat. Linking is the authorization boundary;
there is no separate allowlist environment variable.

### One chat = one account

The binding is keyed by `(channel, externalChatId)`, not by the Telegram user:

- A **private chat** with the bot links to one owner's library.
- A **group/supergroup** chat links to one owner's library; every member of that group can send
  links and receives the results in that group.
- A different group or a different private chat is a separate `BotChat` and can be linked to a
  different owner.
- The same Telegram user can therefore participate in several chats that point at different
  accounts (for example, a personal chat and a family group).

To link a group: add the bot to the group, open `/settings/telegram` while signed in as the account
that should own the group's library, generate a code, and send `/link <code>` in the group. In a group
the bot needs **privacy mode disabled** in BotFather to receive ordinary recipe URLs (commands such
as `/link` are delivered even with privacy mode on). See the setup guide.

## The success message

The success message is one Telegram message (maximum 4,096 characters; the formatter stays under
4,000 for headroom). It contains:

- the recipe title and description;
- times, servings and difficulty when known;
- **all ingredients** in order, with quantity/unit wording, optional/notes/low-confidence markers;
- **both links**: `source` = the URL the user originally sent, and the recipe page on the site;
- cooking steps with step duration/temperature/notes;
- recipe notes;
- a draft warning while the recipe is `DRAFT` or `NEEDS_REVIEW`.

If the recipe is too long, **only the cooking steps are shortened**. Ingredients and both links are
kept; optional description/meta/notes are dropped only if even the ingredients cannot fit. When
steps are cut, the message says so and points to the site link. `…and N more ingredients on the site`
is a last-resort notice for pathological inputs.

Example (Hebrew labels, recipe content stays as imported):

```text
🍽 קציצות

קציצות עגולות

⏱ זמן הכנה: 10 דקות · זמן בישול: 20 דקות · מנות: 4

⚠️ זהו טיוטה — כדאי לבדוק ולאשר אותה באתר.

🛒 מצרכים:
• 500 גרם בקר טחון
• חופן מלח (רשות · דק)

🔗 מקור: https://www.facebook.com/somevideo
🌐 באתר: http://localhost:3000/recipes/<recipeId>

👩‍🍳 אופן ההכנה:
1. מערבבים הכול. (5 דקות)
2. מטגנים עד להזהבה. (10 דקות · 180 C)

📝 הערות:
אפשר להקפיא
```

The same recipe message carries inline navigation: open on Savora, original source, mark as done,
remove, find another recipe, and main menu. A name-search choice list is a message with one select
button per recipe plus a main-menu button.

A failed import sends the localized reason, the source URL, and a link to the import job page on the
site. Submission validation errors (bad/blocked URL) are sent immediately and do not create a job.

### Language

`BOT_LOCALE=he` (default) or `en` controls the bot's own labels, help, link messages, and failure
messages. It does not translate the recipe: the title, ingredients, and steps remain in the language
stored on the recipe. The website's `/settings/telegram` page is Hebrew-first like the rest of the
site.

## Data model

New tables (see `prisma/schema.prisma`, migration `20261216142855_add_bot_channels`):

| Model | Purpose |
| --- | --- |
| `BotChat` | A linked chat identity: `(channel, externalChatId)` → `ownerId`, plus display name/username. Unique per channel + chat. |
| `BotLinkCode` | One-time, 10-minute code generated from the website, bound to an owner and channel. Redeeming sets `usedAt` and `usedByChatId`. |
| `BotImportRequest` | Durable link between a chat and an `ImportJob`, with status `PENDING` / `SENDING` / `SENT` / `FAILED`, attempt count, and last error. |
| `BotSession` | Reserved per-chat JSON state for future multi-step prompts (e.g. a shopping-list confirmation). Not used by URL import. |

`channel` is a free string (`telegram` today; `whatsapp` later) so adding a channel does not need a
migration. `ImportJob.inputChannel` is `TELEGRAM` for this channel; the bot maps future channel names
to `OTHER` until the enum is extended.

Note that several processes share one PostgreSQL database: the Next.js app, the import worker, and
the bot. The existing atomic-claim pattern and tiny sequential writes still apply. The bot should
run as a **single replica** — the `SENDING` recovery assumes one process.

## Code map

```text
bot/
  src/
    index.ts                  # load env, start polling/webhook mode, reconciler, shutdown
    config.ts                 # env parsing/validation (polling default, webhook optional)
    core/
      types.ts                # channel-neutral events, outgoing messages, BotChannel
      router.ts               # commands / URLs / callbacks, private/group chat gate
      commands.ts             # parse /command@bot args
      callbacks.ts            # prefix-based callback registry + helper
      session.ts              # BotSession helpers for future prompts
      urls.ts                 # extract URLs from a message, normalize bare domains
    commands/
      index.ts                # /start, /link, /help registry
      types.ts
    features/
      linking.ts              # redeem code and reply; unlinked helper
      menu.ts                 # main menu text/keyboard and navigation callbacks
      import/
        flow.ts               # submitImport -> BotImportRequest -> background pipeline
        notifications.ts      # claim/deliver/reconcile pending results
      recipes/
        flow.ts               # /recipe, /done, /remove lookup, selection session, callbacks
    render/
      recipe.ts               # success message + truncation rules
      recipe-list.ts          # numbered name-search choices with both links
      import-failure.ts       # failure message
    channels/
      telegram/
        client.ts             # Bot API over fetch: sendMessage, getUpdates, setWebhook, splitting
        parse.ts              # Telegram update -> channel-neutral event
        adapter.ts            # BotChannel implementation
        polling.ts            # getUpdates loop: offset, retry, abort-aware sleep
        health-server.ts      # polling-mode /healthz server
        webhook-server.ts     # optional webhook mode: secret header, JSON body, health check
    callbacks/index.ts        # inline-button handler registration (recipe actions today)
    i18n/                     # he/en labels and error text
src/server/bot/
  links.ts                    # create/redeem codes, bind/list/disconnect chats
  actions.ts                  # Server Actions for /settings/telegram
src/app/(app)/settings/telegram/page.tsx
```

`bot/` uses the app's `@/` path alias and imports the same services (`submitImport`,
`processImportJob`, `getRecipe`, Prisma) rather than calling an internal HTTP API. Run it from the
project root (`tsx bot/src/index.ts`) so the alias and environment are shared. In production it is
the Compose `bot` service; the self-contained `deploy/` folder built by `npm run deploy:prepare`
includes the bot together with the website, worker, and Docker files.

## Extending it

### Adding another message/command

Add a `CommandHandler` to the registry in [`bot/src/commands/index.ts`](../../bot/src/commands/index.ts).
The handler receives the linked chat (`ownerId` included), the channel, the config, and localized
messages. Unknown commands already fall back to help, and the router checks commands before URL
extraction. A handler that needs authorization can rely on `context.chat` being the linked owner's
chat.

### Adding an interactive follow-up (for example saving to the shopping list)

The pieces are already in place:

1. **Send the prompt.** A recipe message is produced by `render/recipe.ts`. To add buttons, return an
   `OutgoingMessage` instead of a plain string, with `inlineKeyboard` (see `OutgoingMessage` in
   `bot/src/core/types.ts`). Telegram maps `callbackData` and `url` buttons in
   `channels/telegram/adapter.ts`.
2. **Register a callback handler.** Add a handler with a prefix such as `shopping` in
   `bot/src/callbacks/index.ts` via `registry.register("shopping", handler)`. Callback data is
   prefixed (`shopping:add:<recipeId>`), and the registry routes by the part before the first `:`.
   The handler should call `context.channel.answerCallback(...)` and may send a follow-up message.
3. **Keep per-chat state if needed.** Use `setBotSession` / `getBotSession` from
   `bot/src/core/session.ts` for a pending choice or multi-step flow; `BotSession` already has an
   optional expiry. Clear it with `clearBotSession`.
4. **Use the domain service.** Import `addRecipesToShoppingList` (or another owner-scoped service)
   from `@/server/shopping-list/service`; the callback's `context.chat.ownerId` is the owner. Keep
   the same rules as the website (owner scope, validation, idempotent add).

The shopping-list flow is implemented: `/shopping <name>` (and the recipe message's
`🛒 הוסף לרשימה` button) merges the recipe's ingredients into the owner's current list, creating a
list on demand through `addRecipeToCurrentShoppingListForBot`.

### Adding WhatsApp

The core, renderer, notification queue, and command registry are channel-neutral, and the channel
boundary is now explicit:

- **Shared settings:** `bot/src/config.ts` exports `BotSettings` (`locale`, `appBaseUrl`,
  `reconcileIntervalMs`, `maxNotifyAttempts`, optional `botUsername`). Core and feature code depend
  only on `BotSettings`; Telegram keeps its own `BotConfig` (transport, token, webhook, host/port).
- **Channel runtime:** `bot/src/core/runtime.ts` defines `BotChannelRuntime`
  (`name`, `channel`, `start()`, `stop()`). Telegram implements it in
  `bot/src/channels/telegram/runtime.ts`; the host (`bot/src/index.ts`) starts every runtime
  independently, so one channel failing to start does not stop the others.
- **Channel registry:** `bot/src/core/channel-registry.ts` resolves adapters by channel name.
  Import results are routed by `BotChat.channel`, and the reconciler only claims/resets requests
  for channels this process serves — so two channel processes can share one database safely.
- **HTTP helpers:** `bot/src/core/http.ts` has the shared body-size cap, constant-time secret
  comparison, JSON/text responses, and URL helper. Telegram's webhook server uses them today;
  WhatsApp can reuse them for its GET verification challenge and `X-Hub-Signature-256` HMAC check.

A WhatsApp adapter therefore needs to:

1. Add `bot/src/channels/whatsapp/`: a client + `BotChannel` adapter (send messages; button/interactive
   mapping as supported), an inbound payload parser to `IncomingEvent`, and a runtime implementing
   `BotChannelRuntime`.
2. Add its config loader/type (WhatsApp credentials, verify token, app secret, phone number id,
   port/path) alongside `BotSettings`. Do not put WhatsApp credentials on `BotConfig`.
3. Register the runtime in `bot/src/index.ts` (and later gate channels from env). Website connect page
   for that channel (`/settings/whatsapp`), extending `buildConnectUrl`, and either extending
   `InputChannel` with `WHATSAPP` or keeping the `OTHER` mapping.
4. Decide the provider first (official Cloud API vs third-party). The webhook server shape and
   inbox payload differ, and only the official API enforces the 24-hour free-form reply window.

The future `BotSession` and callback registry are shared by all channels.

## Transport: polling now, webhook later

- **Default (`BOT_TRANSPORT=polling`):** the bot calls `getUpdates` with a 30 s long-poll timeout and
  handles updates through the same router. No public URL, tunnel, or reverse proxy is needed. The
  offset only advances after an update is handled, so a transient failure retries that update. The
  bot calls `deleteWebhook` on startup so an old webhook cannot conflict with polling.
- **`BOT_TRANSPORT=webhook`:** the standalone HTTP server listens on `BOT_HOST:BOT_PORT` (default
  `0.0.0.0:8081`) at `BOT_WEBHOOK_PATH` (default `/webhook`), requires the secret header, and
  registers itself with `setWebhook` using `TELEGRAM_WEBHOOK_URL` and `TELEGRAM_WEBHOOK_SECRET`.
  `/healthz` is available in both modes (the polling-mode server serves only the health check).
- **Switching later:** change `BOT_TRANSPORT`, set the webhook URL/secret, put a public HTTPS
  route in front of the bot port, and restart. The bot calls `deleteWebhook` when started in polling
  mode and `setWebhook` when started in webhook mode, so the switch is configuration-only. Moving the
  webhook route into the Next.js app (instead of the standalone bot server) is a possible later
  refactor; it is not implemented in this slice.
- Only **one bot process** may poll a given bot token at a time (Telegram returns a getUpdates
  conflict otherwise). The same single-process rule applies to the `SENDING` notification recovery.

## Reliability notes

- **Polling retries** an update whose handler threw (the offset is not advanced); unhandled
  `getUpdates` failures log and retry after a delay. In webhook mode, an unhandled handler/DB failure
  returns 500 so Telegram retries; unsupported updates are acknowledged with 200 and ignored.
- **Webhook registration** (webhook mode only) is attempted on every start with `setWebhook`
  (idempotent) and retried every 60 s until it succeeds. The bot logs the public URL, never the token
  or secret.
- **Long messages** are split by the Telegram client only as a safety net. Recipe messages are
  formatted to fit one message by design; truncation is the product rule for recipes, not splitting
  into parts.
- **Message sending retries** are driven by the reconciler, not an in-process sleep, so a restart
  still gets the result out.
- **Worker dependency:** the bot processes imports itself for speed, but `npm run worker` (or the
  compose `worker` service) should still run so a job interrupted by a bot restart is completed.

## Security and scope

- In webhook mode, calls require Telegram's `X-Telegram-Bot-Api-Secret-Token` header matching
  `TELEGRAM_WEBHOOK_SECRET` (constant-time comparison) and a 1 MiB body cap. In polling mode the bot
  makes outbound calls only; its HTTP port serves just `/healthz` and can be kept private.
- Only linked chats can import. Codes are random (8 characters from a 31-character alphabet),
  single-use, expire after 10 minutes, and a new code invalidates the previous one for that owner.
- Queries and writes are owner-scoped: the bot uses the linked chat's `ownerId` when submitting,
  reading recipes, and reading chat data.
- A link is honored only while the owner account is active. A chat whose owner is disabled is
  treated as unlinked, and the bot API hides disabled owners' recipes/import states and refuses
  their shopping-list writes.
- A private chat or a group/supergroup can be linked; channel posts are ignored. Linking is per
  chat, so everyone in a linked group shares the owner's library and can send links. Share a link
  code only with the group/chat you intend to bind; anyone who can send `/link <code>` before it is
  used can bind their chat to that code's owner. Codes are single-use and short-lived.
- In groups, Telegram only delivers ordinary messages (including recipe URLs) when the bot's privacy
  mode is **disabled** in BotFather. Commands work regardless.
- The Telegram token is only used in the Bot API URL; it is not logged. Webhook secret/token values
  are not printed by the bot.
- There is no per-user rate limiting on bot messages; this is a personal/small-user app. Add
  throttling if it becomes public.

## Known limitations

- Telegram only; there is no native WhatsApp adapter yet. Meta Muse can use the library through the
  recipes-only MCP server (`/api/mcp`; [docs/mcp.md](../mcp.md)).
- Text messages only: photo captions, documents, edited messages, and Telegram `text_link` entities
  embedded in message text are not extracted as URLs.
- Group chats require disabling the bot's privacy mode in BotFather for URL messages to arrive;
  with privacy mode on, only commands/mentions work.
- One bot process per database/bot token (no multi-replica delivery or polling).
- Group membership is not resolved individually: anyone in a linked group acts as the linked owner
  for imports and receives results. Remove the bot from the group or disconnect it in the settings
  page to revoke access.
- A group's title is stored when it is linked; a later title change is only reflected on re-link.
- No duplicate-import detection (the same URL creates a new draft, same as the website).
- No in-bot editing/approval; review and edit on the site.
- Bot "done" records a successful cooking attempt without rating/notes; "remove" moves the recipe
  to the trash (the site's 7-day restore window applies), it is not a permanent purge.
- Recipe lookup matches titles only; it does not search ingredients or full recipe text.
- A numbered choice prompt is per chat and expires after 10 minutes; a new command or URL replaces
  it. Very long choice lists are capped to fit one Telegram message (10 entries by default).
- Manual link code entry is case-insensitive, but codes are short-lived; generate a new one after
  expiry.
- The success message intentionally truncates long cooking instructions; the full recipe is always
  on the site.
