# Telegram bot setup (Savi)

This guide configures **Savi**, Savora's standalone Telegram bot in `bot/`. The default transport is
**long polling**: the bot calls Telegram's `getUpdates`, so you do **not** need a public URL, tunnel, or
reverse proxy. A webhook mode is built in and can be enabled later.

For the design, message behaviour, and group/account rules, see [README.md](README.md).

## What you need

1. A Telegram bot created with **@BotFather**.
2. The app's PostgreSQL database (`DATABASE_URL`: local Compose Postgres, Supabase, etc.), shared
   by the app, worker, and bot.
3. Nothing public for polling. Only if you later switch to webhook mode will you need a public HTTPS
   URL.
4. For group chats: the bot's **privacy mode disabled** in BotFather so it receives ordinary recipe
   URLs (not only commands).

## 1. Create the bot

In Telegram, message **@BotFather**:

```text
/newbot
```

Use **Savi** as the display name and pick a username ending in `bot` (for example `savi_bot`).
Copy the **token** (it looks like
`123456789:AA...`) and the **username** (without `@`). The token is used only by the bot process;
the username builds the `t.me/<username>?start=<code>` button on `/settings/telegram`.

### If you want to use the bot in group chats

By default a bot only receives commands and mentions in groups. To receive recipe URLs posted by
group members:

1. In BotFather, send `/setprivacy`.
2. Choose your bot, then choose **Disable**.
3. If the bot is already in a group, remove it and add it again (or toggle the bot's privacy in the
   group settings) so the change takes effect.

The bot will then receive all text messages in groups it is in. It ignores ordinary chatter and only
acts on commands and messages containing a URL. If privacy stays enabled, `/link <code>` and other
commands still work, but plain recipe URLs in group messages may never reach the bot.

## 2. Add environment variables

Polling mode only needs the token and your site's base URL. Add these to `.env` (see `.env.example`):

```dotenv
TELEGRAM_BOT_TOKEN="123456789:AA..."
TELEGRAM_BOT_USERNAME="savi_bot"
BOT_TRANSPORT="polling"
BOT_LOCALE="he"                 # he or en; recipe content is not translated
APP_BASE_URL="https://recipes.example.com"

# HTTP server used for /healthz (inside Docker Compose port 8081)
BOT_HOST="127.0.0.1"
BOT_PORT="8081"
```

Optional tuning:

```dotenv
BOT_RECONCILE_INTERVAL_MS="3000"  # how often pending results are checked
BOT_NOTIFY_MAX_ATTEMPTS="5"       # send retries before a request is marked FAILED
```

`BOT_HOST=127.0.0.1` is enough for local runs and for a reverse proxy on the same host. In Docker
Compose the container sets `BOT_HOST=0.0.0.0` so the health check works inside the container.

Webhook mode variables are covered in [Optional: webhook mode later](#optional-webhook-mode-later).
In polling mode they are not required and are ignored.

## 3. Run the bot

### Local development

```bash
npm install
npm run db:migrate   # applies the bot tables if you have not migrated yet
npm run bot          # tsx bot/src/index.ts
```

For auto-restart on file changes:

```bash
npm run bot:dev
```

On start the bot:

1. validates the environment (it exits with a list of problems if anything is missing/invalid);
2. starts its health server and logs the listen address;
3. returns interrupted `SENDING` notifications to `PENDING` and starts the reconciler;
4. calls `deleteWebhook` so a previously configured webhook cannot conflict with polling (retried
   until it succeeds);
5. starts the long-polling loop and logs `polling Telegram for updates`.

You can check health:

```bash
curl -s http://127.0.0.1:8081/healthz
# {"ok":true,"service":"telegram-bot","transport":"polling"}
```

In polling mode the HTTP server serves only `/healthz`; there is no `/webhook` route.

### Docker Compose (home server)

The `bot` service is already in `docker-compose.yml` and uses the same image and Postgres database
as `app` and `worker`. For a single-folder server deployment, `npm run deploy:prepare` produces a
self-contained `deploy/` folder (website + Savi + worker + Compose files); run the commands below
from that folder. If the website runs on Netlify + Supabase, use
`docker-compose.worker.yml` on an always-on host instead (see
[NETLIFY_SUPABASE.md](../NETLIFY_SUPABASE.md)):

```bash
docker compose up -d --build
docker compose ps                 # savora-bot should be healthy
docker compose logs -f bot
```

The service waits for the app to be healthy (so migrations have run). In polling mode no port is
published to the host; the health check runs inside the container. If you later switch to webhook
mode, publish the bot port or route a reverse proxy to the container/host port as described below.

Keep the `worker` service running too: the bot processes imports itself, but the worker recovers any
import interrupted by a bot restart or crash.

## 4. Link a chat

### Private chat

1. Sign in to the site at `APP_BASE_URL` and open **טלגרם** in the nav, or go to
   `/settings/telegram`.
2. Click **חיבור הטלגרם**. The page shows a one-time code and, when `TELEGRAM_BOT_USERNAME` is set, an
   **פתיחת הבוט בטלגרם** button that opens `https://t.me/<bot>?start=<code>`.
3. Press **Start** in Telegram. Telegram sends `/start <code>` to the bot, which binds that chat to
   your signed-in account.
4. Alternatively, copy the displayed code and send `/link <code>` to the bot yourself.
5. Refresh the settings page. The chat appears under **חיבורים פעילים**, with a **ניתוק** button.

### Group chat (shared account for several people)

1. Add the bot to the Telegram group.
2. Sign in to the website (Savora) as the account that should own the group's recipes and open
   `/settings/telegram`.
3. Click **חיבור הטלגרם** to generate a code.
4. Copy the command shown on the page (`/link <code>`) and send it **inside the group**.
5. Refresh the settings page; the group appears under **חיבורים פעילים**.

Any member of the linked group can then send recipe URLs and receives the result in the group. The
deep-link button only opens a private chat with the bot, so linking a group requires typing
`/link <code>` in the group.

### One chat — one account decisions

- A binding is per chat (`BotChat` is unique on channel + chat id), not per Telegram user.
- A group of 3 linked to account A uses A's Savora account; another group or private chat can be
  linked to account B and has its own library.
- The same person can have a private chat linked to their own account and also belong to a group
  linked to a shared account.
- Disconnecting a chat on `/settings/telegram` deletes its binding and any pending notifications
  for that chat. Removing the bot from a group also stops it from acting there (the old binding
  remains until you disconnect it; re-adding the bot would use it again). For separate libraries,
  create the additional website account(s) (the seeded account is only one); the schema and services
  are already owner-scoped.

Rules for codes:

- The code is single-use, expires after 10 minutes, and generating a new one invalidates the old one.
- `/start <code>` and `/link <code>` are accepted in private chats, groups, and supergroups.
- Share a code only with the chat you intend to bind: anyone who can send `/link <code>` before the
  code is used can bind their chat to that code's owner.
- A chat can be re-linked to another owner by redeeming a new code; the old binding is replaced.

## 5. Try the import

Send the bot one recipe URL, with or without `https://`, for example:

```text
www.facebook.com/somevideo
```

Expected sequence:

1. The bot replies with the "importing…" acknowledgement.
2. The import job runs through the existing pipeline (Facebook/public page extraction, Schema.org,
   etc.).
3. On success, the bot sends one message with the recipe title/description/meta, ingredients, both
   links (`source` = the URL you sent; site link = `APP_BASE_URL/recipes/<id>`), steps, and notes.
4. On failure, it sends the localized reason, the source URL, and a link to the import job page.

The same works in a linked group; all members see the acknowledgement and result.

You can also watch the job on the site at its `/import/<id>` link (the job's `inputChannel` is
`TELEGRAM`), and edit/approve the draft on the recipe page.

### Try the menu and recipe commands

Send `/help` (or `/start`) in a linked chat to get Savi's main menu: a clear command overview with
buttons for importing, searching, marking done, removing, opening the recipe library/trash, linking
Telegram, and returning to the menu from other messages. Savi registers the same core commands with
Telegram's `/` menu automatically at startup; no BotFather command setup is needed.

To start an import without typing a command, tap **Import recipe** (or send `/import`) and then send
the recipe link. Telegram cannot prefill a URL into the message box from an inline button.

After at least one recipe exists in the linked library, send:

```text
/recipe <recipe name>
```

- If one recipe matches, the bot sends the whole recipe with both links, icon-led sections, and
  navigation buttons (**Done**, **Remove**, **Open on Savora**, **Original source**, **Find
  recipe**, **Main menu**).
- If several recipes match, the bot sends a numbered list (each entry has the Savora link, the
  original URL, and a select button) and waits. Press the button or reply with the number / full
  recipe name to fetch it.
- `/done <name>` records a successful cooking attempt; `/remove <name>` moves the recipe to the
  trash (restorable on the site for 7 days). Both use the same numbered choice flow.

## Optional: webhook mode later

Polling is the default. When you have a public HTTPS URL for the bot, switch without changing the
rest of the system:

1. Generate a secret (`openssl rand -hex 32`) and set:

   ```dotenv
   BOT_TRANSPORT="webhook"
   TELEGRAM_WEBHOOK_URL="https://recipes.example.com/telegram/webhook"
   TELEGRAM_WEBHOOK_SECRET="<secret>"
   # The path the bot's own server receives after any proxy rewriting:
   BOT_WEBHOOK_PATH="/webhook"
   ```

2. Expose the bot's HTTP port over public HTTPS. For example, Caddy on the same domain:

   ```caddyfile
   recipes.example.com {
       handle /telegram/* {
           uri strip_prefix /telegram
           reverse_proxy 127.0.0.1:8081
       }

       handle {
           reverse_proxy 127.0.0.1:3000
       }
   }
   ```

   The proxy must preserve the `X-Telegram-Bot-Api-Secret-Token` header (Caddy does by default). If
   the bot runs in Docker Compose, publish port 8081 to the host (add a `ports` entry such as
   `"${BOT_PORT:-8081}:8081"` to the `bot` service) or route the proxy to the container.

3. Restart the bot. In webhook mode it starts its webhook server, calls `setWebhook` with the public
   URL/secret (retried every 60 seconds if Telegram is unreachable), and logs `webhook registered`.
   `/healthz` remains available.

Troubleshooting webhook mode:

| Symptom | Things to check |
| --- | --- |
| Bot starts but no updates; logs getUpdates conflict | Another process (or webhook mode) still owns the webhook. In polling mode the bot calls `deleteWebhook` on startup; ensure only one bot process is running. |
| Webhook calls return 401 | `TELEGRAM_WEBHOOK_SECRET` and what Telegram has do not match. Restart the bot after changing the secret so `setWebhook` sends the new value. |
| Webhook calls return 500 | Check bot logs. Telegram retries non-2xx responses. |
| Proxy route 404 | The public path after proxy rewriting must equal `BOT_WEBHOOK_PATH`; verify the proxy strips/preserves the prefix as configured. |
| Webhook registered but no delivery | Check `getWebhookInfo` for `last_error_message` and `pending_update_count`; ensure public HTTPS reaches the bot. |

## Troubleshooting (polling and general)

| Symptom | Things to check |
| --- | --- |
| Bot container restarts immediately / exits | `docker compose logs bot`. The startup log lists missing/invalid env vars. Polling needs `TELEGRAM_BOT_TOKEN` and `APP_BASE_URL`; webhook mode additionally requires the webhook URL/secret. |
| Bot starts but never receives messages | Check the log for `polling Telegram for updates` and for getUpdates errors. Only one process can poll a bot token. In groups, disable privacy mode as described above. |
| Bot says the chat is not linked | Use `/settings/telegram` to generate a fresh code; codes expire in 10 minutes and are invalidated by generating another. For groups, send `/link <code>` **inside the group**. |
| Link code says expired/used/invalid | Generate a new code on the settings page. Codes are single-use; a new code invalidates the previous one. |
| Group bot ignores URLs | BotFather privacy mode is still enabled for the bot; disable it and, if needed, remove/re-add the bot to the group. |
| Imports complete on the site but no message arrives | Check the `worker`/bot logs for delivery errors. The reconciler retries pending results every few seconds; after `BOT_NOTIFY_MAX_ATTEMPTS` the request is marked `FAILED` with `lastError` in the database. Verify the chat is still linked (disconnecting deletes its pending requests). |
| Steps are cut off | Expected: ingredients and both links are always kept, cooking steps are shortened when the message would exceed Telegram's limit. The full recipe is at the site link. |
| Messages are in the wrong language | Set `BOT_LOCALE=he` or `en` and restart the bot. Recipe text stays in its imported language. |
| `/webhook` returns 405 for a browser GET (webhook mode) | Expected: Telegram sends POST. Use GET `/healthz` for a health check. |

For deeper inspection in webhook mode, use Telegram's webhook info endpoint (avoid printing the
token in logs):

```bash
curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo" | jq .
```

## Operational notes

- Run **one** bot process per bot token/database. Two pollers conflict; the startup
  `SENDING → PENDING` recovery also assumes a single process.
- The bot shares the PostgreSQL database with the app and worker.
- Back up the database as described in the main [README](../../README.md#backup-and-restore) or
  [NETLIFY_SUPABASE.md](../NETLIFY_SUPABASE.md).
- In polling mode the bot makes outbound requests to `api.telegram.org`; it needs no inbound port.
  Its HTTP server serves only `/healthz` and can stay private.
- Rotating `TELEGRAM_BOT_TOKEN` requires updating `.env` and restarting the bot. Rotating
  `TELEGRAM_WEBHOOK_SECRET` in webhook mode also requires a restart so `setWebhook` passes the new
  secret to Telegram.
- For group accounts, remember that the whole group shares one website account's library: any
  member can import and read results. Remove the bot from the group or disconnect the chat to revoke
  access.
