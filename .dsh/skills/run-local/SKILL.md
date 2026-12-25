---
name: run-local
description: Run the Savora recipe library locally in testing mode with the one-command runner (Docker Compose stack — PostgreSQL, website, import worker, Savi Telegram bot, RabbitMQ — plus Cloudflare Quick Tunnel), verify health, and report the URLs. Use when the user types /run-local or asks to run, start, or locally test the project.
---

# Run Savora locally

This project has a one-command local runner: `npm run local` (which executes
`scripts/dev-local.sh`). Do **not** read the codebase to work out how to start it.

By default the runner starts **testing mode**: the **Docker Compose** stack on the persistent
`postgres-data` volume (Postgres, app, worker, bot, RabbitMQ) plus a **Cloudflare Quick Tunnel** (`cloudflared`
profile). It reads the temporary `https://<random>.trycloudflare.com` URL from cloudflared's logs,
points `APP_BASE_URL` for app/worker/bot at it, waits for health, and prints the tunnel + direct
URLs. The command exits after the stack is healthy; containers (and the tunnel) keep running in
the background. Quick Tunnel URLs are random per cloudflared container and are for testing only.

Cloudflare is part of the default command. Use `--no-tunnel` to skip it (localhost / `.env` URL),
or `--lan` to also bind `0.0.0.0` for direct same-Wi-Fi phone access; combine
`--lan --no-tunnel` to make the LAN IP (`http://<LAN-IP>:<APP_PORT>`) the base URL instead of the
tunnel. `--native` (next dev against `DATABASE_URL` on Postgres) does not manage cloudflared;
start Postgres first (`docker compose up -d postgres`).

## From this chat

```bash
npm run local
```

You can run it in the foreground with the bash tool: it finishes (exit 0) once everything is
healthy, so no long-lived background job is needed for Compose mode. Read its output; it prints
`[local] ✅ ready` and the exact website URL.

If the Docker build fails because the sandbox blocks writing under `~/.docker/buildx`, retry the
same command once with the wider `danger-full-access` sandbox permission and a short justification
(Docker needs that state to build the image). Starting an already-built stack with `--no-build`
does not need it.

Then verify and report:

- The `[local] ✅ ready` block prints the **tunnel URL** (`website`), the direct URL, and bot health.
- `curl -fsS http://127.0.0.1:3010/api/health` → `{"status":"ok"}` (use `APP_PORT` from `.env`)
- `curl -fsS <tunnel-url>/api/health` → `{"status":"ok"}` for the public testing URL
- `docker compose exec -T bot curl -fsS http://127.0.0.1:8081/healthz` → bot health JSON
- `docker compose ps` for service status
- `docker compose --profile tunnel logs --tail=30 cloudflared` if the tunnel URL is missing

Report the **tunnel URL as the phone URL** (from the script output), the local/direct URL, bot
health, and that the tunnel is temporary testing-only.

If the command prints `[local] already running`, report the existing URLs instead of starting a
second copy. To restart: `npm run local -- --restart`. To stop, use the dedicated stop command —
`npm run local:stop` in a terminal or `/stop-local` in this chat (never deletes the `postgres-data`
volume).

## Useful options

```bash
npm run local -- --testing            # explicit testing mode (default: includes Cloudflare tunnel)
npm run local -- --no-tunnel          # compose only, no Cloudflare (localhost / .env URL)
npm run local -- --lan                # bind 0.0.0.0 for same-Wi-Fi phone access (tunnel still on)
npm run local -- --lan --no-tunnel    # LAN only: APP_BASE_URL is http://<LAN-IP>:<APP_PORT>
npm run local -- --native             # native Node processes against DATABASE_URL (no tunnel)
npm run local -- --no-bot             # compose: website + worker only
npm run local -- --no-worker          # compose: website + bot only
npm run local -- --no-build           # compose: skip rebuilding the image
npm run local -- --seed               # also re-seed the account (resets the seeded password)
npm run local -- --port 3005          # another website port
npm run local:stop                    # stop stack/processes + tunnel (volume preserved)
npm run local -- --stop               # same as npm run local:stop
npm run local -- --restart            # stop, then start again
```

Native mode (`--native`) uses the Postgres database in `DATABASE_URL` instead of the Compose
database, and stops the Compose app stack first so only one bot long-polls the same Telegram token.
It leaves the Compose Postgres running when that is the configured database. Use Compose mode by
default when the user wants their existing Telegram link and recipes.

The runner applies pending Prisma migrations and seeds only when the database has no accounts yet.
Do not edit project code or `.env` as part of running this command unless the user asks.
