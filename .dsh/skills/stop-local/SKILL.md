---
name: stop-local
description: Stop the Savora local testing stack (Docker Compose PostgreSQL, app, worker, Telegram bot, RabbitMQ, and the Cloudflare Quick Tunnel), preserving the postgres-data volume. Use when the user types /stop-local or asks to stop the running local project.
---

# Stop Savora locally

This project's local stack is stopped with one command:

```bash
npm run local:stop
```

(equivalent to `npm run local -- --stop`). It stops the Docker Compose services — Postgres, app,
worker, bot, RabbitMQ, and the `cloudflared` Quick Tunnel — and any native runner started with
`--native`. It never deletes the `postgres-data` volume; recipes, Telegram chat links, and imports
are preserved.

Run it in the foreground with the bash tool. Then verify and report:

- `docker compose ps --status running --services` → should print no service names
- `docker compose --profile tunnel ps --status running --services` → should print nothing
- `lsof -nP -iTCP:3010 -sTCP:LISTEN` → should print nothing (port released)
- The command's output ends with `[local] stopped.` and exit code 0

If a command reports nothing was running, that is fine — report that the stack is already stopped.
Do not run `docker compose down -v` or delete the `postgres-data` volume. Do not edit project files.
