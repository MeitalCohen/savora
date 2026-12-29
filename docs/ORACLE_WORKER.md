# Deploy the Savi bot (and optional worker) free on Oracle Cloud

This is the step-by-step guide for the **Netlify + Supabase** setup: the website, MCP server, and
OAuth stay on Netlify, the database stays on Supabase, and a free **Oracle Cloud Always Free** ARM
VM runs the background process(es) from [`docker-compose.worker.yml`](../docker-compose.worker.yml):

- `bot` — Savi Telegram bot in long-polling mode (`bot/src/index.ts`), started by default
- `worker` — optional import recovery/cleanup loop (`scripts/worker.ts`), only with
  `--profile worker`

The website now handles recovery and cleanup itself (pending-import polling paths plus the
scheduled Netlify maintenance function), so the worker container is only a backstop. All containers
are **outbound-only** (Supabase Postgres, Telegram, recipe sites, DeepSeek). No domain, TLS
certificate, or public port is needed — only SSH (port 22) for administration. Do **not** open
3000, 5432, or 8081.

The Oracle VM does **not** run the website, the database, or Prisma migrations. Netlify/Supabase
own those. The bot (and optional worker) simply connect(s) to the same Supabase database.

## 0. Collect these values first

From **Netlify → Site configuration → Environment variables**:

| Value | Where it goes on the VM | Notes |
| --- | --- | --- |
| `APP_BASE_URL` | `APP_BASE_URL` | Exact public HTTPS origin, e.g. `https://your-site.netlify.app`, no trailing slash |
| `DEEPSEEK_API_KEY` | `DEEPSEEK_API_KEY` | Optional; needed if AI conversation import should work in the worker |
| `AI_PROVIDER`, `AI_MODEL`, `DEEPSEEK_BASE_URL` | same names | Copy if you customized them on Netlify |

From **Supabase → Connect**:

- A **Session pooler** connection string (port **5432**), or the **Direct** connection if your VM
  has IPv6. Do **not** use the Transaction pooler (port 6543) for the worker/bot — long-lived
  processes need the session/direct URL.
- Append `&uselibpqcompat=true` to the connection string (keep `sslmode=require`). Without it,
  `pg` 8.23 treats `sslmode=require` as `verify-full` and fails with
  `self-signed certificate in certificate chain`.
- The database password must be URL-encoded if it contains special characters such as `@`, `#`,
  `/`, or `?`.
- Keep the pool small: `PRISMA_PG_POOL_MAX="3"` is plenty for the worker + bot and respects the
  free-tier connection budget.

From **@BotFather**:

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_BOT_USERNAME` (without `@`)

> **Only one polling bot per token.** Telegram allows a single `getUpdates` consumer. Stop any
> local stack or other host that runs Savi with the same token before starting the Oracle bot
> (`npm run local:stop` on your Mac), otherwise the Oracle bot logs `409 Conflict`.

## 1. Create the Oracle Cloud account (Always Free)

1. Go to <https://signup.oraclecloud.com> and sign up.
2. Fill in country, name, email, then the CAPTCHA. Click **Verify my email** (the link is valid
   for 30 minutes).
3. Set a password that satisfies the policy and choose a **Cloud Account Name**.
4. Choose a **Home Region**. **This cannot be changed later**, and Always Free compute/storage
   must live in the home region — pick the region closest to you.
5. Enter address and phone number.
6. Add a **credit/debit card** for identity verification (a small temporary hold may appear; it
   is released and the card is not charged unless you upgrade to a paid account).
7. Accept the terms and click **Start my free trial**. Wait for the welcome email / console
   access.

Always Free notes (verify current limits in the console — Oracle changes them):

- Ampere A1 (`VM.Standard.A1.Flex`): per Oracle's current Always Free page, the allowance is
  **1,500 OCPU-hours + 9,000 GB-hours per month ≈ 2 OCPUs and 12 GB of memory continuously**.
  You can split this across instances or use it all in one.
- Also free: up to two AMD micro instances, 200 GB of block storage (boot volumes included),
  and 10 TB/month outbound data transfer.
- Always Free compute instances may be **reclaimed if idle** for 7 days: CPU 95th percentile
  < 20% **and** network < 20% **and** (for A1) memory < 20%. See
  [Idle reclamation](#10-optional-idle-reclamation-insurance) below.

## 2. Create the ARM VM

1. In the OCI Console open the navigation menu → **Compute → Instances → Create instance**.
2. Name it `savora-worker`.
3. Leave the availability domain on the default (or pick the one with capacity).
4. **Image and shape:**
   - Image: **Canonical Ubuntu 24.04** (aarch64) — Always Free-eligible.
   - Shape: **VM.Standard.A1.Flex** (Ampere ARM).
   - OCPUs: **1** (or 2), memory: **6 GB** (or 12 GB). 1 OCPU / 6 GB is more than enough to run
     the worker + bot; 2 OCPU / 12 GB builds the image faster.
5. **Networking:** keep the default VCN/subnet (public subnet, assign a public IPv4). The default
   security list allows SSH (22) — that is the only inbound port you need. Do not add rules for
   3000, 5432, or 8081. Optionally restrict ingress 22 to your own IP.
6. **SSH keys:** paste your public key (`cat ~/.ssh/id_ed25519.pub`). If you let Oracle generate a
   key pair, download the private key immediately — it cannot be downloaded again.
7. **Boot volume:** the 50 GB default is fine (200 GB total Always Free).
8. Click **Create** and wait until the instance state is **RUNNING**. Copy the **Public IP
   address**.

If you get **"Out of host capacity"**: try the other availability domain, retry later, or upgrade
the account to **Pay As You Go**. Upgrading keeps Always Free resources free and removes the
capacity restriction (set compartment quotas if you want a hard ceiling).

Connect from your Mac:

```bash
ssh -i ~/.ssh/id_ed25519 ubuntu@<PUBLIC_IP>
```

The default user on Ubuntu images is `ubuntu`.

## 3. Install Docker on the VM

On the VM:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
exit
```

Reconnect with SSH (group membership only applies to new sessions), then verify:

```bash
docker --version
docker compose version
```

Optional: add 2 GB of swap so builds never run out of memory:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 4. Copy the deployment folder to the VM

The deployment folder is self-contained and excludes tests, docs (except the deployment guides),
and `.env` files.

On your Mac, from the repository root:

```bash
npm run deploy:prepare
tar -C deploy -czf - . | ssh -i ~/.ssh/id_ed25519 ubuntu@<PUBLIC_IP> \
  'mkdir -p ~/savora && tar -xzf - -C ~/savora'
```

(`rsync -a deploy/ ubuntu@<PUBLIC_IP>:~/savora/` works too after
`sudo apt-get install -y rsync` on the VM.) Cloning the repository on the VM with a read-only
deploy key or PAT is an equally valid option.

The VM now has `~/savora/` with `docker-compose.worker.yml`, `Dockerfile`, `scripts/`, `src/`,
`bot/`, `prisma/`, and `docs/`.

## 5. Create `.env` on the VM

```bash
cd ~/savora
cp .env.example .env
chmod 600 .env
nano .env
```

Replace the contents with your real values (the bot host's compose file only needs these):

```dotenv
NODE_ENV="production"
APP_BASE_URL="https://<your-site>.netlify.app"

# Supabase Session pooler (port 5432) — NOT the transaction pooler (6543).
# Append &uselibpqcompat=true; URL-encode special characters in the password.
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require&uselibpqcompat=true"
PRISMA_PG_POOL_MAX="3"

TELEGRAM_BOT_TOKEN="<BotFather token>"
TELEGRAM_BOT_USERNAME="Savi_recipe_bot"
BOT_TRANSPORT="polling"
BOT_LOCALE="he"

# Only if AI conversation import is used (same values as Netlify).
AI_PROVIDER="deepseek"
DEEPSEEK_API_KEY="<same key as Netlify>"

# No RabbitMQ needed for Savi/Muse; the compose file also forces this to empty.
RABBITMQ_URL=""
```

Notes:

- **Do not copy the local `DATABASE_URL`** (`localhost:5433/...`) from your Mac's `.env`.
- Leave out `POSTGRES_*`, `SEED_*`, `AUTH_SECRET`, `SIGNUP_ENABLED` — the bot host's compose file
  does not use them, and the web app on Netlify owns sign-in and migrations.
- The compose file requires `APP_BASE_URL` (interpolated from `.env`); the rest are passed to the
  containers through `env_file: .env`. `MAINTENANCE_CRON_SECRET` belongs on Netlify, not on this VM.
- Validate interpolation before starting:

```bash
docker compose -f docker-compose.worker.yml config
```

## 6. Build and start the bot (worker optional)

```bash
cd ~/savora
docker compose -f docker-compose.worker.yml up -d --build
```

This starts the **bot only**. Add the optional worker backstop with:

```bash
docker compose -f docker-compose.worker.yml --profile worker up -d --build
```

The first build compiles the Docker image (the repo Dockerfile also builds the Next.js app in its
builder stage), so it takes roughly 5–20 minutes on the VM. If it is too slow or runs out of
memory, build on your Mac instead (Apple Silicon is also arm64, so the image matches the Oracle
VM) and copy it over the same SSH connection:

```bash
# On the Mac, from the repository root:
docker build -t savora:local .
docker save savora:local | gzip | ssh -i ~/.ssh/id_ed25519 ubuntu@<PUBLIC_IP> \
  'gunzip | docker load'
```

Then on the VM start without rebuilding:

```bash
cd ~/savora
docker compose -f docker-compose.worker.yml up -d
```

Check the result:

```bash
docker compose -f docker-compose.worker.yml ps
docker compose -f docker-compose.worker.yml logs --tail 50 bot
# Only if you enabled the optional worker:
docker compose -f docker-compose.worker.yml --profile worker logs --tail 50 worker
```

Expected log lines:

- bot: `[bot] health server listening on 0.0.0.0:8081/healthz (polling mode)`
- optional worker: `[worker] started — polling every 2000ms, reclaiming jobs older than 120000ms`

The bot container should become `healthy` within ~30 seconds. Containers use
`restart: unless-stopped`, and Docker starts at boot, so they come back after a reboot.

## 7. Verify end-to-end

1. Open the Netlify site, sign in, and import a recipe URL — it should complete and appear in the
   library.
2. Send Savi a recipe URL in Telegram (private chat): it should import and reply with the full
   recipe and a link back to the site.
3. Check that the bot log stays clean. If you enabled the optional worker, its log should show
   only the startup line plus job lines when a job is picked up, and restarting it should not
   break pending imports.
4. Optional reboot test: `sudo reboot`, reconnect, and run `docker compose -f
   docker-compose.worker.yml ps` — the bot (and worker, if enabled) should be `Up`.

## 8. Updating later

On your Mac, from the repository root:

```bash
npm run deploy:prepare
tar -C deploy -czf - . | ssh -i ~/.ssh/id_ed25519 ubuntu@<PUBLIC_IP> \
  'tar -xzf - -C ~/savora'
```

On the VM:

```bash
cd ~/savora
docker compose -f docker-compose.worker.yml up -d --build
```

`.env` is preserved because it is not part of the deployment folder. After editing `.env`,
recreate the containers so they pick up the new values:

```bash
docker compose -f docker-compose.worker.yml up -d --force-recreate
```

Do not run `prisma migrate deploy` on this host — Netlify's build owns migrations.

## 9. Security checklist

- `chmod 600 .env` — the file contains the Supabase password, Telegram token, and DeepSeek key.
- Keep only port 22 inbound, ideally restricted to your own IP. Use SSH keys, not passwords.
- Never commit `.env`; never inline secrets into Dockerfiles, Compose files, or shell history
  (use the `.env` file).
- Supabase backups remain your database safety net; test a restore occasionally.
- If a token/key leaks, rotate it in BotFather / Supabase / DeepSeek and recreate the containers.

## 10. Optional: idle-reclamation insurance

Oracle may reclaim an Always Free compute instance that stays idle for 7 days (CPU 95th percentile
< 20%, network < 20%, and memory < 20% — see the
[Always Free resources documentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)).
The bot keeps long-polling Telegram (and the optional worker polls every 2 seconds), so the VM is
never fully idle, but CPU/network usage can still look low. If you want to be safe, keep one metric
above 20% on purpose. A minimal CPU keepalive for a 2-OCPU instance:

```bash
sudo apt-get install -y stress-ng
sudo tee /etc/systemd/system/savora-keepalive.service >/dev/null <<'UNIT'
[Unit]
Description=Keep the Always Free VM above Oracle's idle threshold
After=network.target

[Service]
Nice=19
ExecStart=/usr/bin/stress-ng --cpu 1 --cpu-load 25 --timeout 0
Restart=always

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now savora-keepalive
```

For a 1-OCPU instance use `--cpu-load 30` instead of 25 so the total stays above 20%. This is an
optional safeguard; monitor the instance and adjust as needed.

## 11. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `self-signed certificate in certificate chain` | Append `&uselibpqcompat=true` to `DATABASE_URL` |
| `Connection terminated` / timeouts / too many connections | Use the Supabase **session pooler** (5432), not the transaction pooler (6543); check the project is not paused; lower `PRISMA_PG_POOL_MAX` |
| Bot logs `409 Conflict` / `terminated by other getUpdates` | Another bot process polls the same token — stop the local stack or old host |
| `Out of host capacity` when creating the VM | Try another availability domain, retry later, or upgrade to Pay As You Go |
| Docker build killed / exit 137 | Add swap, use a 2 OCPU / 12 GB shape, or build on your Mac and copy the image |
| Bot never replies | Check `docker compose -f docker-compose.worker.yml logs bot`; confirm `TELEGRAM_BOT_TOKEN`, `APP_BASE_URL`, and that the user linked the chat from `/settings/telegram` |
| Website import stays QUEUED | Confirm the Netlify site has `MAINTENANCE_CRON_SECRET` and its scheduled function is running (Netlify → Functions → `maintenance`); check Netlify logs for `[maintenance]` errors, or enable the optional worker profile as a backstop |
