# Netlify + Supabase deployment (website + Meta Muse MCP)

This is the free-friendly production setup:

- **Website, MCP server, OAuth:** Netlify (Next.js runtime, free HTTPS `*.netlify.app` URL).
- **Database:** Supabase Postgres (free tier; watch connection limits and idle pausing).
- **Savi Telegram bot:** a small always-on Docker host (optional if you only use Muse; the
  long-polling bot needs a persistent process).
- **Import recovery + retention cleanup:** the website itself. Pending-import polling paths
  reclaim interrupted jobs, and the scheduled Netlify function
  (`netlify/functions/maintenance.mts`) calls `/api/cron/maintenance` every 5 minutes for stale
  imports, retention purges, and RabbitMQ outbox retries. The standalone worker container is optional.

The repository now uses **PostgreSQL everywhere**. There is no SQLite/`better-sqlite3` code left;
the self-hosted Docker option runs Postgres as a Compose service instead
(see [DEPLOYMENT.md](DEPLOYMENT.md)).

## 1. Create the Supabase database

1. Create a Supabase project and save the database password.
2. In **Connect**, copy two connection strings:
   - **Transaction pooler** (port `6543`) → `DATABASE_URL` for the Netlify runtime. Serverless
     functions open many short connections; the pooler keeps that within Supabase's budget.
   - **Direct** (or **Session pooler**, port `5432`) → `DIRECT_URL` for migrations, seed, and the
     bot host (and optional worker). If direct IPv6 is unavailable, use the session-pooler URL.
   Keep `sslmode=require` **and append `&uselibpqcompat=true`** to both URLs. `pg` 8.23 treats
   `sslmode=require` as `verify-full`; Supabase's certificate chain is not in Node's trust store, so
   without the compatibility flag the seed/runtime fails with `self-signed certificate in
   certificate chain`. `uselibpqcompat=true` restores libpq semantics (still encrypted). For Prisma
   7's driver adapter, the app's `pg` pools already respect small pool limits.
3. Run the migrations and first-admin seed once. Either let the Netlify build do it (the build
   command runs `prisma migrate deploy` + `prisma/seed.ts --if-empty` + `next build`), or run it
   from your machine with the two URLs exported:

   ```bash
   DATABASE_URL="postgresql://...6543/postgres?sslmode=require&uselibpqcompat=true" \
   DIRECT_URL="postgresql://...5432/postgres?sslmode=require&uselibpqcompat=true" \
   npm run db:deploy

   DATABASE_URL="postgresql://...6543/postgres?sslmode=require&uselibpqcompat=true" \
   DIRECT_URL="postgresql://...5432/postgres?sslmode=require&uselibpqcompat=true" \
   SEED_USERNAME="admin" SEED_EMAIL="you@example.com" SEED_PASSWORD="<strong password>" \
   SEED_DISPLAY_NAME="Savora Admin" \
   npm run db:seed
   ```

   The seed is idempotent with `--if-empty`; re-running without it updates the seeded admin's
   password and signs that account out everywhere.
4. **Backups:** Supabase backups/PITR depend on the plan. In addition, copy the database off-site
   periodically, for example:

   ```bash
   pg_dump "$DIRECT_URL" -Fc -f "savora-$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```

   Test a restore before relying on it. Free Supabase projects can pause after inactivity; check
   the current terms.

## 2. Deploy the website on Netlify

`netlify.toml` in the repo root already sets the build command, publish directory, Node 24, and
the `@netlify/plugin-nextjs` plugin.

1. Netlify → **Add new site → Import an existing project** → choose
   `MeitalCohen/savora`, branch `main`.
2. Add environment variables (Site configuration → Environment variables). Use the exact public
   site origin, e.g. `https://<site>.netlify.app`:

   ```dotenv
   DATABASE_URL="postgresql://...6543/postgres?sslmode=require&uselibpqcompat=true"
   DIRECT_URL="postgresql://...5432/postgres?sslmode=require&uselibpqcompat=true"
   APP_BASE_URL="https://<site>.netlify.app"
   AUTH_SECRET="<openssl rand -base64 32>"
   RESEND_API_KEY="<from https://resend.com/api-keys>"
   EMAIL_FROM="Savora <no-reply@your-verified-domain.example>"
   SEED_USERNAME="admin"
   SEED_EMAIL="you@example.com"
   SEED_DISPLAY_NAME="Savora Admin"
   SEED_PASSWORD="<strong password>"
   SIGNUP_ENABLED="false"
   MCP_OAUTH_SIGNING_KEY="<RSA PKCS8 PEM on one line>"
   MCP_OAUTH_REDIRECT_HOSTS="agent.meta.ai,muse.ai,platform.muse.ai"
   TELEGRAM_BOT_USERNAME="your_savi_bot"
   MAINTENANCE_CRON_SECRET="<openssl rand -base64 32>"
   PRISMA_PG_POOL_MAX="1"
   MCP_OAUTH_PG_POOL_MAX="1"
   ```

   Optional: `RESEND_API_KEY` + `EMAIL_FROM` (enable the forgot-password email; both empty =
   sending disabled), `DEEPSEEK_API_KEY`, `BOT_API_TOKEN` (only for external REST bots), `MCP_TOKEN` +
   `MCP_USER_ID` (single-user MCP fallback), and `RABBITMQ_URL` only if you need bot import events.
   `MAINTENANCE_CRON_SECRET` authenticates the scheduled maintenance call; without it the endpoint
   stays disabled and recovery only happens while a pending import page is being polled. Do **not**
   put `TELEGRAM_BOT_TOKEN` or RabbitMQ credentials on Netlify unless you need them there; the bot
   host has its own `.env`.
   `npm run build:netlify` runs `npm run deploy:check:netlify` first and fails on missing/invalid
   `DATABASE_URL`, `DIRECT_URL`, `APP_BASE_URL`, or `AUTH_SECRET`.

   Netlify's secrets scanner fails the build if an environment variable's value appears anywhere
   in the repo or build output. `MCP_OAUTH_REDIRECT_HOSTS` has a public, documented default, so
   `netlify.toml` sets `SECRETS_SCAN_OMIT_KEYS="MCP_OAUTH_REDIRECT_HOSTS,SECRETS_SCAN_OMIT_KEYS"`
   (the setting must include its own key name, otherwise its value is scanned). Do not override
   `SECRETS_SCAN_OMIT_KEYS` in the UI with a value that lacks those two keys.
3. Trigger a deploy by pushing/merging a **real commit** to `main`. The newer Netlify experience
   builds Git-connected apps on push and calls deploys "versions"; there is no separate *Trigger
   deploy* button in the app flow, and an empty commit can show **Didn't build**. Settings live
   under **Manage**; deploy logs live under **Activity → Deploys**. The build applies migrations,
   seeds the first admin only when the database is empty, and builds the Next.js app. Check
   `https://<site>.netlify.app/api/health` returns `{"status":"ok"}`.
   If a deploy says **Didn't build**, open **Manage → Build & deploy** and verify the base directory
   is the repo root, build command is `npm run build:netlify`, publish directory is `.next`, and
   Node is 24; save, then push a real change or trigger a build hook.
4. Netlify's Git integration redeploys on pushes to `main`. For safer flow, protect `main` in
   GitHub so only PRs with green CI merge; Netlify then builds the merged commit. The existing
   Docker deploy workflow (`deploy.yml`) still targets a self-hosted Compose host and skips until
   its `DEPLOY_*` secrets exist.
5. `APP_BASE_URL` must not have a trailing slash. If your Netlify site name changes, update it and
   redeploy (OAuth registrations and Muse connections are tied to the issuer URL).

## 3. Run the Savi bot (worker optional)

Full Oracle Cloud Always Free walkthrough (account signup → VM → Docker → `.env` → verify):
[ORACLE_WORKER.md](ORACLE_WORKER.md).

On an always-on Docker host (Oracle Cloud Always Free ARM VM, home server, Orange Pi):

```bash
git clone https://github.com/MeitalCohen/savora.git ~/savora
cd ~/savora
cp .env.example .env && chmod 600 .env
# edit .env:
#   DATABASE_URL=<Supabase session/direct URL>   # long-lived processes, not the transaction pooler
#   APP_BASE_URL=https://<site>.netlify.app
#   TELEGRAM_BOT_TOKEN=...  TELEGRAM_BOT_USERNAME=...
#   BOT_TRANSPORT=polling
#   RABBITMQ_URL=            # empty: no RabbitMQ needed for Savi/Muse
docker compose -f docker-compose.worker.yml up -d --build
```

By default this starts only the bot. `MAINTENANCE_CRON_SECRET` on Netlify drives the scheduled
recovery/cleanup pass; the bot processes its own imports in-process and reconciles undelivered
chat notifications itself.

- The bot long-polls Telegram (outbound-only; no port needed).
- Use the **session/direct** Supabase URL here, not the transaction pooler.
- Without this host, the website and search/edit MCP tools still work.
- The standalone worker is an optional backstop (`--profile worker` on the same Compose command)
  for hosts without a Netlify schedule or when you want RabbitMQ outbox retries in a persistent
  process. Configure `MAINTENANCE_CRON_SECRET` on Netlify instead if you can.
- If you need RabbitMQ bot events, add a broker and set `RABBITMQ_URL`; it is not required for
  Muse/Savi.

## 4. Connect Meta Muse in WhatsApp

Follow [docs/mcp.md](mcp.md#1-connect-meta-muse-oauth-21-recommended). Before pasting the connector
prompt, verify from the public internet:

```bash
curl -sS "$APP_BASE_URL/.well-known/oauth-protected-resource"
curl -i "$APP_BASE_URL/api/mcp"    # expect 401 + WWW-Authenticate
```

Use OAuth 2.1 in Muse (never paste a Savora password or bearer token into the chat). Leave
`MCP_OAUTH_REDIRECT_HOSTS` at its Muse default. If a proxy/WAF tends to challenge automated
requests, exclude `/api/mcp`, `/api/mcp-auth/*`, and `/.well-known/*` from browser JS challenges;
Meta's servers must reach them directly.

## 5. Security checklist

- [ ] `SIGNUP_ENABLED=false` for a personal deployment (preflight warns while open; Netlify env
      is the only source of truth there).
- [ ] `AUTH_SECRET` is 32+ random characters; `MCP_OAUTH_SIGNING_KEY` is a real RSA key; rotate
      keys only by deliberately reconnecting Muse. `MAINTENANCE_CRON_SECRET` is a separate random
      value and is only used by the scheduled maintenance call.
- [ ] Supabase database credentials are only in Netlify/host server environment variables, never
      `NEXT_PUBLIC_*`, the repo, or a browser. The app talks to Postgres server-side only.
- [ ] Do not expose the Supabase anon/service-role key to clients; this app does not use the
      Supabase client SDK. The database user has full table access, and app-level owner checks are
      the authorization boundary.
- [ ] Protect `main`; use PRs + green CI. Supabase migrations run once in the Netlify build before
      the new deployment serves.
- [ ] Review Muse's approval policy for destructive/write tools; revoke connections from
      Settings → Muse (MCP) if needed.
- [ ] Copy database backups off-site and test a restore.
- [ ] Rate-limit public endpoints at a proxy/edge if available; the OAuth rate limits are
      per-instance in serverless.

## 6. Local development against Postgres

`npm test` and the Playwright automation need a disposable Postgres server; by default the helper
connects to local `DATABASE_URL` (localhost only) and creates/drops `savora_test` / `savora_automation`.
In CI, `TEST_DATABASE_URL` points at the service container. Start a local server with:

```bash
docker compose up -d postgres
# .env: DATABASE_URL="postgresql://savora:<password>@localhost:5432/savora?schema=public"
npm run db:deploy
npm run db:seed
npm test
```

Never point `TEST_DATABASE_URL` at production.
