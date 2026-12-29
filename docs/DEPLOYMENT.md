# Savora + Savi deployment and testing guide

This guide covers the **self-hosted Docker Compose** deployment: PostgreSQL, Savora, Savi, the
worker, and RabbitMQ all run on one always-on host. For the free-friendly **Netlify + Supabase**
setup (website/MCP/OAuth on Netlify, Postgres on Supabase), see
[NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md).

> **Database:** the app now uses **PostgreSQL everywhere** (Prisma + `@prisma/adapter-pg`).
> Docker Compose includes a `postgres` service; SQLite is no longer supported. Existing SQLite
> development data is not migrated automatically — start fresh or migrate it separately.

## Recommended free-safe starting points

Pick one:

- **Netlify + Supabase:** website, MCP server, and OAuth on Netlify's free HTTPS URL; Postgres on
  Supabase; Savi bot on a small always-on Docker host (the standalone worker is optional — the
  website now recovers imports and sweeps retention itself). See
  [NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md) and `docker-compose.worker.yml`.
- **One Docker host:** an **Oracle Cloud Always Free ARM VM**, home server, or Orange Pi runs the
  full Compose stack (Postgres + app + worker + bot + RabbitMQ). Free web platforms that provide
  no persistent disk (or spin down) cannot run this stack as-is.

- **Database:** PostgreSQL 17. Self-hosted Compose keeps it in the `postgres-data` volume; back it
  up with [`scripts/backup-db.sh`](../scripts/backup-db.sh) and copy backups off-host (see
  [Automated backups](#automated-backups)). On Supabase, use the managed database's backups plus
  off-site `pg_dump` copies.
- **HTTPS with a stable URL:** Netlify provides a free `*.netlify.app` HTTPS URL. On a Docker host,
  use your own domain with Caddy (Let's Encrypt) or a named Cloudflare Tunnel; a free DuckDNS
  subdomain is a no-cost fallback. Cloudflare **Quick** Tunnels are testing-only because the URL
  changes on every restart and breaks Muse OAuth connections.
- **Free-tier caveats:** review Oracle's Always Free idle-reclamation terms; free managed Postgres
  services have quotas and can pause when idle.

## What runs where (self-hosted Compose)

| Component | Where | Notes |
| --- | --- | --- |
| PostgreSQL | `postgres` container | Database for app, worker, and Savi; loopback port for native dev |
| Savora website + API | `app` container | Publishes port `3000` on `127.0.0.1` by default |
| Import worker | `worker` container | Same image and database as the app |
| Savi Telegram bot | `bot` container | Long polling by default; no public port needed |
| RabbitMQ | `rabbitmq` container | Needed only for external-bot events; host ports are loopback-only |
| PostgreSQL data | `postgres-data` Docker volume | Shared by app, worker, and Savi |
| Cloudflare Quick Tunnel | optional `cloudflared` container | **Development/testing only**; not started by default; not needed by Savi |

One small always-on host is enough. Good options:

- A small VPS (Hetzner, DigitalOcean, Linode, etc.) with Ubuntu + Docker.
- A home server or Orange Pi with Docker.
- For a free temporary test, run Docker locally on your Mac and expose only port 3000 with a
  Cloudflare Quick Tunnel (`cloudflared tunnel --url http://127.0.0.1:3000`).

> **Only one stack per Docker host.** Compose uses fixed container names (`savora`,
> `savora-postgres`, `savora-bot`, `savora-worker`, `savora-rabbitmq`). If you already ran the
> local testing stack (`npm run local`) on this machine, stop it first with `npm run local:stop`
> (the data volume is preserved); otherwise `docker compose up` fails with a container-name
> conflict.

## 1. Test locally first (recommended)

From the repository root:

```bash
npm install
cp .env.example .env
chmod 600 .env            # contains DB, auth, bot, and seed secrets
# edit .env: set POSTGRES_PASSWORD (URL-safe), AUTH_SECRET, SEED_* and DATABASE_URL
docker compose up -d postgres
npm run db:deploy
npm run db:seed
npm run dev               # http://localhost:3000
```

Unit/integration tests and the Playwright automation also need a disposable Postgres server:

```bash
docker compose up -d postgres
npm test                  # creates/drops a savora_test database on localhost
npm run test:automation   # creates/drops savora_automation
```

`TEST_DATABASE_URL` can point at a dedicated test Postgres (CI uses a service container); never
point it at production.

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
POSTGRES_USER="savora"
POSTGRES_PASSWORD="<strong URL-safe password>"
POSTGRES_DB="savora"
POSTGRES_PORT="5432"
DATABASE_URL="postgresql://savora:<same-password>@localhost:5432/savora?schema=public"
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
SIGNUP_ENABLED="false"                        # personal/private site; set true to allow self-service sign-up
POSTGRES_USER="savora"
POSTGRES_PASSWORD="<strong URL-safe password>"
POSTGRES_DB="savora"
POSTGRES_PORT="5432"
DATABASE_URL="postgresql://savora:<same-password>@localhost:5432/savora?schema=public"
AUTH_SECRET="<openssl rand -base64 32>"
# Forgot-password email (Resend). Both empty = sending disabled.
RESEND_API_KEY="<from https://resend.com/api-keys>"
EMAIL_FROM="Savora <no-reply@your-verified-domain.example>"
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

- `APP_BASE_URL` must be the **public HTTPS** URL; it is used in recipe links sent by Savi and in
  the password-reset link.
- `AUTH_SECRET` must be at least 32 characters. Rotating it signs everyone out.
- `RESEND_API_KEY` / `EMAIL_FROM` enable the "forgot password" email. Leave both empty to disable
  sending; users still get the same generic response and the server log notes why no mail went out.
  `EMAIL_FROM` must use a domain verified in Resend.
- `BOT_API_TOKEN` is only for `/api/bots/*` and external bots; Savi itself does not use it in this
  phase.
- Meta Muse / MCP clients use **OAuth 2.1** and each user's existing Savora account. Set a real
  `MCP_OAUTH_SIGNING_KEY` and public `APP_BASE_URL`; a missing/placeholder key disables OAuth but
  leaves personal tokens working. `MCP_OAUTH_REDIRECT_HOSTS` defaults to the Meta Muse callback
  hosts above. Personal tokens can still be created in **Settings → Muse (MCP)**, and
  `MCP_TOKEN` + `MCP_USER_ID` remain an optional single-user fallback; leave both empty for the
  normal multi-user setup. The OAuth server's `mcp_oauth_*` tables are part of the committed
  Postgres migrations. Setup, the Muse prompt, and troubleshooting are in [docs/mcp.md](mcp.md).
- Use URL-safe Postgres (`POSTGRES_PASSWORD`) and RabbitMQ credentials (`A-Z a-z 0-9 - _ .`),
  because Compose embeds them in connection URLs.
- For Netlify + Supabase, the environment variables and build steps differ — follow
  [NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md) instead of this Compose section.
- `RABBITMQ_URL` in `.env` is for a host-side broker; Compose overrides it inside containers with
  the `rabbitmq` service hostname.
- **Self-service sign-up** is open by default at `/signup`. Set `SIGNUP_ENABLED="false"` for a
  personal/private deployment; the login page hides the sign-up link and the server action rejects
  registrations unless they carry a valid invitation. Admins can generate single-use invite links
  under `/admin/invites` and send them to specific people. If you leave sign-up open, restrict the
  site at the reverse proxy (or keep it LAN-only and behind a private tunnel) and review accounts
  at `/admin/users`. The preflight warns while sign-up is open.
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
> for local testing. For production, use [Netlify + Supabase](NETLIFY_SUPABASE.md) or a named
> Cloudflare Tunnel behind your own domain. **Savi never needs this tunnel** because Telegram
> long polling is outbound-only.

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
- [ ] Sign-up policy is deliberate: set `SIGNUP_ENABLED=false` for a private site (or restrict it
      at the reverse proxy if you want registration open to a limited audience).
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

Take a backup while the stack is running:

```bash
./scripts/backup-db.sh
```

It runs `pg_dump` (custom format) inside the `postgres` container and keeps the newest snapshots in
`backups/`. Restore a backup by stopping the application processes and restoring with
`pg_restore`:

```bash
docker compose stop app worker bot
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' \
  < backups/savora-<timestamp>.dump
docker compose up -d
```

Test a restore into a scratch database before relying on it.

### Automated backups

Add cron entries on the host (adjust the path):

```cron
0 4 * * * cd /opt/savora && ./scripts/backup-db.sh >> /var/log/savora-backup.log 2>&1
15 4 * * * rclone copy /opt/savora/backups remote:savora-backups >> /var/log/savora-backup.log 2>&1
```

`scripts/backup-db.sh` keeps `BACKUP_KEEP` (default 14) snapshots in `backups/`, and is also run by
every pipeline deploy before containers are replaced. Copy backups off-host with `rclone` (for
example to Cloudflare R2's free tier) and test a restore periodically. For Supabase, use the
managed backups plus off-site `pg_dump "$DIRECT_URL"` copies (see
[NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md)).

Upgrade after pulling new code:

```bash
git pull
docker compose up -d --build
```

Migrations run automatically on app start, and the first-run seed is skipped because accounts
already exist. Run `docker compose exec app npx prisma db seed` only when you intentionally want to
reset the seeded admin's password or re-create a missing seeded account.

## 6. Continuous deployment (GitHub Actions)

[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) deploys to the Docker host after
the `CI` workflow succeeds on `main`, or manually from **Actions → Deploy production → Run
workflow**. Until the secrets below exist it finishes with a warning and skips; it does not break
CI.

Prerequisites:

1. The host has `git`, Docker Engine + Compose, `curl`, and a checkout of this repository with a
   production `.env` (`chmod 600 .env`). Bring the stack up once manually first (sections 2.3–2.4).
2. A deploy SSH key whose public half is in the host user's `~/.ssh/authorized_keys`, and that user
   can run Docker (`sudo usermod -aG docker <user>`; then sign out and back in).
3. Create the GitHub environment **production** under Settings → Environments with required
   reviewers and deployment branches limited to `main`, then add the repository secrets:

| Secret | Value |
| --- | --- |
| `DEPLOY_HOST` | host or IP address |
| `DEPLOY_USER` | SSH user on the host |
| `DEPLOY_PATH` | absolute path to the repo checkout, e.g. `/home/ubuntu/savora` |
| `DEPLOY_SSH_KEY` | private key for the deploy user |
| `DEPLOY_KNOWN_HOSTS` | `ssh-keyscan -H <host>` output (verify the fingerprint first) |
| `DEPLOY_PORT` | optional, defaults to 22 |

Each deploy runs [`scripts/deploy-server.sh`](../scripts/deploy-server.sh) on the host: it fetches
and checks out the exact passing commit (detached HEAD; untracked `.env` and `backups/` are kept),
writes a PostgreSQL backup, builds the image, runs `preflight-deploy.mjs`, recreates the stack, and
waits up to 60 seconds for `/api/health`. A preflight failure stops before the stack is replaced; a
health failure fails the workflow. For a rollback, dispatch the workflow with the previous commit
SHA in the optional `deploy_ref` input (or revert the commit and push). Only one deploy runs at a
time.

## 7. Netlify + Supabase

The Postgres + Netlify migration is implemented: Prisma `postgresql` + `@prisma/adapter-pg`, a
Postgres baseline migration (including the OAuth tables), `netlify.toml` with the Next.js runtime,
and `docker-compose.worker.yml` for the Savi bot host (the worker profile is optional; maintenance
runs on Netlify via the scheduled function). Follow [NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md) for
the step-by-step setup.

Remaining optional work:

1. Migrate existing SQLite data separately if you need it (the new schema starts fresh by default).
2. Phase 2–3 of the [separation roadmap](ROADMAP_SAVI_SEPARATION.md) for a proper bot API and an
   API-only Savi.
3. Cross-replica rate limiting; the OAuth/login rate limits are per-process/in-memory.

## 8. Attach to Meta Muse in WhatsApp (MCP)

The MCP server runs inside the app at `/api/mcp`; no extra service is needed. Before connecting:

- [ ] `APP_BASE_URL` is the stable public HTTPS origin (no trailing slash).
- [ ] `MCP_OAUTH_SIGNING_KEY` is a real RSA PKCS8 PEM, not the placeholder (generate it as shown in
      [docs/mcp.md](mcp.md)). Leave `MCP_OAUTH_REDIRECT_HOSTS` at the Muse default unless you add
      other clients.
- [ ] From outside the host, discovery and the auth challenge work:
      `curl -sS "$APP_BASE_URL/.well-known/oauth-protected-resource"` and
      `curl -i "$APP_BASE_URL/api/mcp"` (expect `401` with a `WWW-Authenticate` header).
- [ ] The reverse proxy forwards `/api/mcp`, `/api/mcp-auth/*`, and the root `/.well-known/*`
      paths, does not redirect them to `/login`, and does not put a browser JS challenge or WAF
      rule in front of them (Cloudflare Bot Fight Mode can block Meta's servers).
- [ ] Put per-IP rate limits and request logging at the proxy; the MCP endpoint itself has no
      separate rate limit.
- [ ] In Muse or Muse inside WhatsApp, paste the connector prompt from
      [docs/mcp.md section 1](mcp.md#1-connect-meta-muse-oauth-21-recommended). Choose OAuth 2.1,
      sign in on the Savora login page (never paste the password into the chat), approve consent,
      and ask Muse to test the tools.
- [ ] Set Muse's approval policy to require approval for write/destructive tools. Revoke the
      connected app from Settings → Muse (MCP) if needed.
- [ ] Keep the URL stable: changing `APP_BASE_URL` or the signing key requires reconnecting the
      connector.
