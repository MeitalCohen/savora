# Savora + Savi deployment and testing guide

This guide covers the **first, simple deployment** described in
[ROADMAP_SAVI_SEPARATION.md](ROADMAP_SAVI_SEPARATION.md): Savora, Savi, the worker, and the
optional RabbitMQ broker all run from one Docker Compose stack on an always-on host.

> **Important:** Savora currently uses Prisma + SQLite. It is ready for a Docker host (a small
> VPS, home server, or Orange Pi). It is **not yet ready for Netlify + Supabase**; that requires
> Phase 1 of the roadmap (Postgres provider, `@prisma/adapter-pg`, Netlify config, and a worker
> host). Do not deploy this version to Netlify expecting persistence to work.

## What runs where

| Component | Where | Notes |
| --- | --- | --- |
| Savora website + API | `app` container | Publishes port `3000` on `127.0.0.1` by default |
| Import worker | `worker` container | Same image and SQLite volume as the app |
| Savi Telegram bot | `bot` container | Long polling by default; no public port needed |
| RabbitMQ | `rabbitmq` container | Needed only for external-bot events; host ports are loopback-only |
| SQLite data | `savora-data` Docker volume | Shared by app, worker, and Savi in this phase |
| Cloudflare Quick Tunnel | optional `cloudflared` container | **Development/testing only**; not started by default; not needed by Savi |

One small always-on host is enough. Good options:

- A small VPS (Hetzner, DigitalOcean, Linode, etc.) with Ubuntu + Docker.
- A home server or Orange Pi with Docker.
- For a free temporary test, run Docker locally on your Mac and expose only port 3000 with a
  Cloudflare Quick Tunnel (`cloudflared tunnel --url http://127.0.0.1:3000`).

> **Only one stack per Docker host.** Compose uses fixed container names (`savora`,
> `savora-bot`, `savora-worker`, `savora-rabbitmq`). If you already ran the local testing stack
> (`npm run local`) on this machine, stop it first with `npm run local:stop` (the data volume is
> preserved); otherwise `docker compose up` fails with a container-name conflict.

## 1. Test locally first (recommended)

From the repository root:

```bash
npm install
cp .env.example .env
chmod 600 .env            # contains AUTH_SECRET, the bot token, and the seed password
# edit .env with your values
npm run db:migrate
npm run db:seed
npm run dev               # http://localhost:3000
```

In two more terminals:

```bash
npm run bot
npm run worker
```

Set these in `.env` for local testing:

```dotenv
APP_BASE_URL="http://localhost:3000"
AUTH_SECRET="<output of openssl rand -base64 32>"
SEED_USERNAME="admin"
SEED_EMAIL="admin@example.com"
SEED_DISPLAY_NAME="Savora Admin"
SEED_PASSWORD="<a password you choose>"
TELEGRAM_BOT_TOKEN="<token from @BotFather>"
TELEGRAM_BOT_USERNAME="<your bot username without @>"
BOT_TRANSPORT="polling"
```

Checklist:

- [ ] `npm test` passes.
- [ ] `npm run test:automation` passes (real Chrome; the saved ChatGPT sample imports as two recipes).
- [ ] `npm run build` passes.
- [ ] You can sign in at `http://localhost:3000/login`.
- [ ] You can create a recipe and import a URL from the website.
- [ ] `/settings/telegram` generates a link code and the bot accepts `/start <code>` or `/link <code>`.
- [ ] Sending a recipe URL to Savi in a private chat imports it and replies with the recipe.
- [ ] `npm run worker` logs a clean loop and nothing fails.

## 2. Deploy with Docker on a VPS or home server

### 2.1 Prepare the host

Use Ubuntu (or any Linux with Docker). Install Docker Engine and the Compose plugin, then verify:

```bash
docker --version
docker compose version
```

Allow inbound ports **80** and **443** for HTTPS. Do not expose 3000, 5672, or 15672 publicly;
Compose binds them to `127.0.0.1` by default.

### 2.2 Get the code onto the host

**Option A — single deployment folder (recommended).** From the source checkout, build the
self-contained bundle and copy only that folder to the host:

```bash
npm run deploy:prepare
rsync -a deploy/ user@your-host:~/savora/
```

`deploy/` contains everything Docker needs for the website (Savora), the Telegram bot (Savi), the
import worker, RabbitMQ Compose config, Prisma migrations/seed, `Dockerfile`, `docker-compose.yml`,
`.env.example`, the container start/preflight scripts, and the deployment-facing docs
(`docs/DEPLOYMENT.md`, `docs/bot/*`). Tests, ADRs/design docs, caches, databases, and `.env` files
are excluded. It is generated from the repository and git-ignored, so edit the source and rerun
`npm run deploy:prepare` to refresh it.

**Option B — clone the repository.**

```bash
git clone <your-repository-url> savora
cd savora
```

Make sure the changes you want deployed are committed and pushed. Both options produce the same
runtime code; the Docker build ignores tests and docs either way.

Then `cd` into the folder on the host (`~/savora` above, or the repository root for Option B) and
continue with section 2.3.

### 2.3 Configure `.env`

```bash
cp .env.example .env
chmod 600 .env
nano .env
```

Set at least:

```dotenv
APP_BASE_URL="https://your-domain.example"   # public HTTPS URL, no trailing slash
AUTH_SECRET="<openssl rand -base64 32>"
SEED_USERNAME="admin"
SEED_EMAIL="admin@example.com"
SEED_DISPLAY_NAME="Savora Admin"
SEED_PASSWORD="<strong password>"
TELEGRAM_BOT_TOKEN="<from @BotFather>"
TELEGRAM_BOT_USERNAME="your_savi_bot"
BOT_TRANSPORT="polling"
BOT_LOCALE="he"
BOT_API_TOKEN="<openssl rand -base64 32>"
# MCP OAuth 2.1 for Meta Muse (see docs/mcp.md; required for Muse sign-in)
MCP_OAUTH_SIGNING_KEY="<RSA private key PEM from openssl genpkey>"
MCP_OAUTH_REDIRECT_HOSTS="agent.meta.ai,muse.ai,platform.muse.ai"
# Optional single-user MCP fallback (normal MCP uses OAuth or per-user tokens)
MCP_TOKEN="<openssl rand -base64 32>"
MCP_USER_ID="<admin user id from /admin/users/<id>>"
RABBITMQ_DEFAULT_USER="savora"
RABBITMQ_DEFAULT_PASS="<strong URL-safe password>"
RABBITMQ_URL="amqp://savora:<same-password>@rabbitmq:5672/"
```

Notes:

- `APP_BASE_URL` must be the **public HTTPS** URL; it is used in recipe links sent by Savi.
- `AUTH_SECRET` must be at least 32 characters. Rotating it signs everyone out.
- `BOT_API_TOKEN` is only for `/api/bots/*` and external bots; Savi itself does not use it in this
  phase.
- Meta Muse / MCP clients use **OAuth 2.1** and each user's existing Savora account. Set a real
  `MCP_OAUTH_SIGNING_KEY` and public `APP_BASE_URL`; a missing/placeholder key disables OAuth but
  leaves personal tokens working. `MCP_OAUTH_REDIRECT_HOSTS` defaults to the Meta Muse callback
  hosts above. Personal tokens can still be created in **Settings → Muse (MCP)**, and
  `MCP_TOKEN` + `MCP_USER_ID` remain an optional single-user fallback; leave both empty for the
  normal multi-user setup. OAuth creates its own `mcp_oauth_*` tables in the SQLite database on
  first use (no new Prisma migration). Setup, the Muse prompt, and troubleshooting are in
  [docs/mcp.md](mcp.md).
- Use URL-safe RabbitMQ credentials (`A-Z a-z 0-9 - _ .`), because they are embedded in
  `RABBITMQ_URL`.
- `RABBITMQ_URL` in `.env` is for a host-side broker; Compose overrides it inside containers with
  the `rabbitmq` service hostname.
- **Self-service sign-up is enabled** at `/signup`: anyone who can reach the site can create an
  account. If the site is publicly reachable, restrict it at the reverse proxy (or keep it
  LAN-only / behind a private tunnel) and review accounts at `/admin/users`.
- `npm run deploy:check` (or the container preflight in 2.4) validates this file before you start
  and flags placeholders, missing secrets, and invalid bot/RabbitMQ settings.

### 2.4 Build and start

Build the image, check the configuration, then start:

```bash
docker compose build
docker compose run --rm --no-deps app node scripts/preflight-deploy.mjs
docker compose up -d --build
```

The preflight flags placeholder/missing secrets (`AUTH_SECRET`, `SEED_*`, the Telegram token,
RabbitMQ credentials, the MCP OAuth signing key, …) before anything starts. If Node is installed on
the host you can run the same check without Docker: `node scripts/preflight-deploy.mjs`.

Runtime requirement: **Node.js ≥ 24.12** (the Docker image uses Node 24). The MCP OAuth library
requires it; `.nvmrc` is 24. If a local host-side run uses an older Node, use a 24.12+ runtime.

First start **initializes the data automatically**: the app container applies pending migrations
(`prisma migrate deploy`) and creates the first admin account from `SEED_*` **only when the
database has no accounts**. No manual seed step is required. Restarting or rebuilding never resets
an existing password or signs users out.

The seeded account is marked as a **site admin**, so it can open `/admin` to manage accounts and
watch recent activity. The migration also promotes the earliest existing account when upgrading an
older single-user database.

To reset the seeded admin's password later (or re-create a missing account), run the seed
explicitly:

```bash
docker compose exec app npx prisma db seed
```

Check:

```bash
docker compose ps
docker compose logs -f app
docker compose logs -f bot
docker compose logs -f worker
curl -fsS http://127.0.0.1:3000/api/health
```

### 2.5 Put HTTPS in front of Savora

Caddy on the same host is the shortest path. Example `/etc/caddy/Caddyfile`:

```caddyfile
your-domain.example {
    reverse_proxy 127.0.0.1:3000
}
```

```bash
sudo systemctl reload caddy
```

With `NODE_ENV=production`, the session cookie is `Secure`; signing in over plain HTTP on the
internet will not work. Use HTTPS (Caddy, a named Cloudflare Tunnel, or another reverse proxy).
The Quick Tunnel in section 2.6 is only for development/testing.

Caddy's `reverse_proxy` forwards all paths, including the OAuth discovery endpoints under
`/.well-known/*` and `/api/mcp-auth/*`, so no extra route config is needed. If your reverse proxy
uses an allowlist or rewrites routes, make sure it forwards those paths and the
`WWW-Authenticate` response header, and does not redirect `/.well-known/*` to `/login`.

### 2.6 Optional — development/testing only: temporary public URL without a domain

> **Development and testing only.** Cloudflare Quick Tunnels are not a production hosting
> solution: they have no uptime guarantee, get a new random URL on every restart, and are meant
> for local testing. For production, use Netlify + Supabase (Phase 1) or a named Cloudflare
> Tunnel behind your own domain. **Savi never needs this tunnel** because Telegram long polling
> is outbound-only.

For a quick test on your Mac:

```bash
# terminal 1: Savora on localhost:3000
npm run dev
# or the Docker stack

# terminal 2: temporary HTTPS tunnel
cloudflared tunnel --url http://127.0.0.1:3000
```

Set `APP_BASE_URL` to the tunnel's HTTPS URL and restart the app/bot so links point there. Quick
tunnels change URL when restarted, so use a stable domain for anything longer than a test.

You can also run cloudflared in Docker instead of installing it on the host. The Compose file has
an opt-in `tunnel` profile (development/testing only; it is not part of a normal
`docker compose up`):

```bash
docker compose --profile tunnel up -d cloudflared
docker compose logs cloudflared    # copy the https://....trycloudflare.com URL
```

The tunnel container calls the app over the Compose network (`http://app:3000`), so the app does
not need to be published publicly. Stop it when finished:

```bash
docker compose --profile tunnel stop cloudflared
```

Only the website needs this tunnel; Savi uses Telegram long polling and never needs a public port.

## 3. Create and connect Savi

1. In Telegram, message **@BotFather**.
2. `/newbot` — set the display name to **Savi** and pick a username ending in `bot`.
3. Copy the **token** into `TELEGRAM_BOT_TOKEN`; set `TELEGRAM_BOT_USERNAME` to the username
   without `@`.
4. If Savi will be used in groups, disable privacy mode in BotFather (`/setprivacy`) and re-add
   the bot to the group.
5. Restart the bot after changing `.env`:

```bash
docker compose up -d --force-recreate bot
```

6. Sign in to Savora, open `/settings/telegram`, generate a one-time code, and press **Start** or
   send `/link <code>` in the target chat.
7. Send Savi a recipe URL and confirm it replies with the full recipe and a link to
   `APP_BASE_URL/recipes/<id>`.

## 4. Test checklist before using it for real

- [ ] `docker compose run --rm --no-deps app node scripts/preflight-deploy.mjs` reports no errors.
- [ ] First start created the admin: `docker compose logs app` shows `Seeded user "..."` (and a
      restart logs `skipping first-run seed`).
- [ ] Sign-up policy is deliberate: `/signup` is open to anyone who can reach the site — restrict it
      at the reverse proxy / keep the site private if that is not wanted.
- [ ] Website login works over HTTPS.
- [ ] Manual recipe entry, edit, favorite, trash/restore, and shopping list work.
- [ ] Website URL import completes and creates a `NEEDS_REVIEW` draft.
- [ ] Savi import in a private chat completes.
- [ ] Savi import in a linked group chat completes for that group's owner.
- [ ] Unlinked chats get the connect message, not an import.
- [ ] Stopping and restarting the stack keeps recipes and account data.
- [ ] `docker compose restart worker` does not break pending imports.
- [ ] Backup command below produces a valid file.

## 5. Backup and upgrade

Backup the SQLite volume while the stack is running:

```bash
docker compose exec app node -e "const db=require('better-sqlite3')('/data/savora.db'); db.backup('/tmp/backup.db').then(()=>console.log('ok'))"
docker compose cp app:/tmp/backup.db ./savora-$(date +%F).db
```

Restore by stopping the stack, replacing `/data/savora.db` inside the `savora-data` volume, and
starting again.

Upgrade after pulling new code:

```bash
git pull
docker compose up -d --build
```

Migrations run automatically on app start, and the first-run seed is skipped because accounts
already exist. Run `docker compose exec app npx prisma db seed` only when you intentionally want to
reset the seeded admin's password or re-create a missing seeded account.

## 6. What is still needed for Netlify + Supabase

This stack is the **test / first deployment** path. Moving to Netlify + Supabase requires:

1. Prisma `postgresql` provider and `@prisma/adapter-pg`.
2. Supabase connection strings: pooled URL for Netlify Functions and a direct URL for migrations.
3. A Postgres baseline migration and optional SQLite → Postgres data migration.
4. Netlify build/deploy configuration with environment variables.
5. A separate always-on host for Savi and the worker (they cannot run as Netlify Functions).
6. Phase 2–3 of the [separation roadmap](ROADMAP_SAVI_SEPARATION.md) for a proper bot API.

Do not point the current SQLite image at Netlify expecting `/data/savora.db` to persist; Netlify
Functions do not have a durable local disk.
