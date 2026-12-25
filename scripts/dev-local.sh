#!/usr/bin/env bash
#
# One-command local runner for Savora.
#
#   npm run local                 # TESTING MODE (default): Compose stack + Cloudflare Quick Tunnel
#   npm run local -- --no-tunnel  # Compose stack only (localhost; no public URL)
#   npm run local -- --lan        # bind the site on the LAN (phone on same Wi-Fi; tunnel still on)
#   npm run local -- --native     # native Node processes instead (website + worker + bot, no tunnel)
#   npm run local -- --no-bot     # skip the bot
#   npm run local -- --no-worker  # skip the worker
#   npm run local -- --no-build   # compose only: start without rebuilding the image
#   npm run local -- --seed       # re-run the idempotent seed (resets the seed password)
#   npm run local -- --stop       # stop the stack/processes started earlier
#   npm run local -- --restart    # stop, then start again
#   npm run local -- --port 3005  # use another website port
#
# Default (Docker Compose) uses the persistent `postgres-data` volume, which is where the Telegram
# bot links and imported recipes live. Native mode uses the Postgres database in DATABASE_URL.
#
# Testing mode starts the `cloudflared` Compose profile, reads the temporary
# https://<random>.trycloudflare.com URL from its logs, and re-points APP_BASE_URL for app/worker/bot
# at that URL. The URL changes whenever a new cloudflared container is created; Quick Tunnels are
# for testing only, never production.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PID_FILE="$ROOT/.local-dev.pids"

BACKEND="compose"
LAN=0
TESTING=1
TESTING_EXPLICIT=0
START_BOT=1
START_WORKER=1
DO_SEED=0
BUILD=1
MODE="start"
PORT_ARG=""

usage() {
  cat <<'EOF'
Usage: npm run local [-- options]

Default (Docker Compose testing mode): builds and starts Postgres + app + worker + bot + RabbitMQ,
starts a Cloudflare Quick Tunnel (cloudflared), points APP_BASE_URL and the bot at the temporary
public URL, waits for health, and prints all URLs. Data lives in the `postgres-data` Docker volume,
so Telegram links and recipes persist across runs.

Options:
  --testing      Testing mode (default): start Cloudflare Quick Tunnel and use its public URL
  --no-tunnel    Do not start Cloudflare; use the localhost/LAN url from .env
  --native       Use native Node processes (next dev + worker + bot) against DATABASE_URL (no tunnel)
  --lan          Bind the website on 0.0.0.0 for direct phone access on the same Wi-Fi;
                 combine with --no-tunnel to make the LAN IP the APP_BASE_URL instead of the tunnel
  --no-bot       Do not start the Telegram bot
  --no-worker    Do not start the import worker
  --no-build     Compose only: skip `docker compose build` (faster if no code changed)
  --seed         Re-run the idempotent seed (updates the seeded account's password)
  --port <n>     Website port (default: APP_PORT from .env, else 3000)
  --stop         Stop the runner/stack that was started earlier
  --restart      Stop any earlier runner, then start again
  -h, --help     Show this help

Environment overrides:
  APP_PORT, APP_BASE_URL, PORT (native), BOT_PORT (native)

Stop: Ctrl+C (native) or `npm run local -- --stop` from another terminal.
NOTE: `--stop` stops containers but never deletes the `postgres-data` volume.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --native) BACKEND="native" ;;
    --testing) TESTING=1; TESTING_EXPLICIT=1 ;;
    --no-tunnel) TESTING=0; TESTING_EXPLICIT=0 ;;
    --lan) LAN=1 ;;
    --no-bot) START_BOT=0 ;;
    --no-worker) START_WORKER=0 ;;
    --no-build) BUILD=0 ;;
    --seed) DO_SEED=1 ;;
    --port)
      shift
      PORT_ARG="${1:?--port requires a value}"
      ;;
    --stop) MODE="stop" ;;
    --restart) MODE="restart" ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[local] unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
  shift
done

env_value() {
  # Reads KEY="value" (or KEY=value) from .env without sourcing it. Missing key => empty, exit 0.
  [ -f .env ] || return 0
  { grep -E "^[[:space:]]*$1=" .env | tail -1 | cut -d= -f2- | sed -E 's/^["'\'']//; s/["'\'']$//'; } || true
}

lan_ip() {
  # Best-effort LAN IPv4 for this machine (macOS ipconfig, Linux hostname -I).
  local iface ip
  if command -v ipconfig >/dev/null 2>&1; then
    iface="$(route -n get default 2>/dev/null | awk '/interface:/{print $2}' | head -1 || true)"
    if [ -n "$iface" ]; then
      ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
      if [ -n "$ip" ]; then echo "$ip"; return 0; fi
    fi
    for iface in en0 en1 en2 en3; do
      ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
      if [ -n "$ip" ]; then echo "$ip"; return 0; fi
    done
  fi
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  if [ -n "$ip" ]; then echo "$ip"; return 0; fi
  return 1
}

ENV_APP_PORT="$(env_value APP_PORT)"
ENV_APP_BASE_URL="$(env_value APP_BASE_URL)"
ENV_BOT_PORT="$(env_value BOT_PORT)"
ENV_RABBITMQ_PORT="$(env_value RABBITMQ_PORT)"
ENV_RABBITMQ_MANAGEMENT_PORT="$(env_value RABBITMQ_MANAGEMENT_PORT)"
ENV_POSTGRES_PORT="$(env_value POSTGRES_PORT)"

APP_PORT="${APP_PORT:-${ENV_APP_PORT:-3000}}"
APP_BASE_URL="${APP_BASE_URL:-$ENV_APP_BASE_URL}"
BOT_PORT="${BOT_PORT:-${ENV_BOT_PORT:-8081}}"
RABBITMQ_PORT="${RABBITMQ_PORT:-${ENV_RABBITMQ_PORT:-5672}}"
RABBITMQ_MANAGEMENT_PORT="${RABBITMQ_MANAGEMENT_PORT:-${ENV_RABBITMQ_MANAGEMENT_PORT:-15672}}"
POSTGRES_PORT="${POSTGRES_PORT:-${ENV_POSTGRES_PORT:-5432}}"

# Native mode defaults to the same host port as Compose so links and the bot stay consistent.
PORT="${PORT:-$APP_PORT}"

if [ -n "$PORT_ARG" ]; then
  if [ "$BACKEND" = "compose" ]; then
    APP_PORT="$PORT_ARG"
  else
    PORT="$PORT_ARG"
  fi
fi

if [ "$BACKEND" = "native" ]; then
  if [ -z "$APP_BASE_URL" ] || { [[ "$APP_BASE_URL" =~ ^http://localhost:[0-9]+/?$ ]] && [ "$PORT" != "$APP_PORT" ]; }; then
    APP_BASE_URL="http://localhost:$PORT"
  fi
else
  APP_BASE_URL="${APP_BASE_URL:-http://localhost:$APP_PORT}"
fi
APP_BASE_URL="${APP_BASE_URL%/}"

# Validate the website port (native and compose both need it).
CHECK_PORT="$APP_PORT"
if [ "$BACKEND" = "native" ]; then CHECK_PORT="$PORT"; fi
if ! [[ "$CHECK_PORT" =~ ^[0-9]+$ ]] || [ "$CHECK_PORT" -lt 1 ] || [ "$CHECK_PORT" -gt 65535 ]; then
  echo "[local] invalid port: $CHECK_PORT" >&2
  exit 1
fi

# --lan: bind 0.0.0.0 so a phone on the same Wi-Fi can reach the host port. With testing mode
# (default) APP_BASE_URL is later replaced by the public Quick Tunnel URL; with --no-tunnel the
# LAN URL itself is used (direct phone access).
LOCAL_URL="http://localhost:$CHECK_PORT"
LAN_URL=""
if [ "$LAN" = 1 ]; then
  LAN_IP="$(lan_ip || true)"
  if [ -z "$LAN_IP" ]; then
    echo "[local] could not determine this machine's LAN IP. Set APP_BASE_URL manually or use a tunnel." >&2
    exit 1
  fi
  LAN_URL="http://$LAN_IP:$CHECK_PORT"
  DIRECT_URL="$LAN_URL"
  APP_BASE_URL="$LAN_URL"
  export APP_BIND=0.0.0.0
else
  DIRECT_URL="$LOCAL_URL"
  export APP_BIND="${APP_BIND:-127.0.0.1}"
fi

# Native mode does not manage cloudflared; testing mode is Compose-only.
if [ "$BACKEND" = "native" ]; then
  if [ "$TESTING" = 1 ] && [ "$TESTING_EXPLICIT" = 1 ]; then
    echo "[local] Cloudflare testing mode is only available in Docker Compose mode; drop --native." >&2
    exit 1
  fi
  TESTING=0
fi

# Values passed to the processes. Compose interpolation also picks these up (shell wins over .env).
export APP_PORT APP_BASE_URL POSTGRES_PORT
if [ "$BACKEND" = "native" ]; then
  export PORT BOT_PORT
fi

# -----------------------------------------------------------------------------------
# Native process helpers (used by --native and for stopping an older native runner)
# -----------------------------------------------------------------------------------
pid_alive() {
  kill -0 "$1" 2>/dev/null
}

any_pid_alive() {
  local line pid
  [ -f "$PID_FILE" ] || return 1
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    pid="${line##*:}"
    if [ -n "$pid" ] && pid_alive "$pid"; then
      return 0
    fi
  done < "$PID_FILE"
  return 1
}

kill_tree() {
  local pid="$1" child
  for child in $(pgrep -P "$pid" 2>/dev/null || true); do
    kill_tree "$child"
  done
  kill "$pid" 2>/dev/null || true
}

stop_native() {
  local line pid contents
  if [ -f "$PID_FILE" ]; then
    echo "[local] stopping native processes..."
    # Remove the marker first so a supervisor that is still running exits quietly.
    contents="$(cat "$PID_FILE")" || true
    rm -f "$PID_FILE"
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      pid="${line##*:}"
      if [ -n "$pid" ] && pid_alive "$pid"; then
        kill_tree "$pid"
      fi
    done <<< "$contents"
  fi
}

port_in_use() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

http_ok() {
  curl -fsS -m 2 "$1" >/dev/null 2>&1
}

wait_for_http() {
  local url="$1" name="$2" tries="${3:-60}" i=0
  while [ "$i" -lt "$tries" ]; do
    if http_ok "$url"; then
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  echo "[local] $name did not become ready at $url after ${tries}s" >&2
  return 1
}

# -----------------------------------------------------------------------------------
# Docker Compose helpers
# -----------------------------------------------------------------------------------
compose_available() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1
}

compose_running_services() {
  docker compose ps --status running --services 2>/dev/null || true
}

compose_all_running() {
  local running
  running="$(compose_running_services)"
  grep -qx "app" <<< "$running" || return 1
  grep -qx "rabbitmq" <<< "$running" || return 1
  if [ "$START_WORKER" = 1 ]; then grep -qx "worker" <<< "$running" || return 1; fi
  if [ "$START_BOT" = 1 ]; then grep -qx "bot" <<< "$running" || return 1; fi
  return 0
}

compose_any_running() {
  [ -n "$(docker compose ps --status running -q 2>/dev/null || true)" ]
}

compose_lan_bound() {
  # True when the host port is published on all interfaces (--lan), rather than 127.0.0.1.
  lsof -nP -iTCP:"$APP_PORT" -sTCP:LISTEN 2>/dev/null \
    | awk 'NR>1 {print $9}' \
    | grep -qE "^(\*|0\.0\.0\.0|\[::\]):$APP_PORT$"
}

compose_tunnel_running() {
  docker compose --profile tunnel ps --status running --services 2>/dev/null | grep -qx "cloudflared"
}

compose_read_tunnel_url() {
  # The Quick Tunnel URL is printed once in cloudflared's log; take the newest match.
  docker compose --profile tunnel logs --no-color --tail=400 cloudflared 2>/dev/null \
    | grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' \
    | tail -1 || true
}

wait_for_tunnel_url() {
  local tries="${1:-60}" i=0 url=""
  while [ "$i" -lt "$tries" ]; do
    url="$(compose_read_tunnel_url)"
    if [ -n "$url" ]; then
      echo "$url"
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

compose_app_base_url() {
  docker compose exec -T app printenv APP_BASE_URL 2>/dev/null | tr -d '\r' | tail -1 || true
}

stop_compose() {
  # Stop application containers only: never use `down -v`; the postgres-data volume holds the
  # user's data. Postgres is left running so native mode can keep using it.
  if compose_available; then
    if [ -n "$(docker compose ps --status running -q 2>/dev/null || true)" ] || compose_tunnel_running; then
      echo "[local] stopping Docker Compose services (volume is preserved)..."
      docker compose --profile tunnel stop app worker bot rabbitmq cloudflared >/dev/null 2>&1 || true
    fi
  fi
}

compose_db_has_users() {
  local count
  count="$(docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM \"User\""' 2>/dev/null | tr -d '[:space:]' || true)"
  case "$count" in
    ''|*[!0-9]*) return 1 ;;
  esac
  [ "$count" -gt 0 ]
}

print_ready() {
  echo ""
  echo "[local] ✅ ready"
  echo "[local]    website:    $APP_BASE_URL"
  echo "[local]    login:      $APP_BASE_URL/login"
  if [ "$MODE_BACKEND" = "compose" ]; then
    echo "[local]    mode:       Docker Compose stack (Postgres volume: postgres-data)"
    if [ "$TESTING" = 1 ]; then
      echo "[local]    tunnel:     $APP_BASE_URL (Cloudflare Quick Tunnel — temporary, testing only)"
      echo "[local]    direct:     $DIRECT_URL"
    elif [ "$LAN" = 1 ]; then
      echo "[local]    direct:     $LAN_URL (LAN)"
    fi
    if [ "$START_BOT" = 1 ]; then
      echo "[local]    bot health: docker compose exec bot curl -fsS http://127.0.0.1:8081/healthz"
    fi
    if [ "$START_WORKER" = 1 ]; then
      echo "[local]    worker:     running (recovery + trash/activity purge)"
    fi
    echo "[local]    logs:       docker compose logs -f app worker bot"
    if [ "$TESTING" = 1 ]; then
      echo "[local]    tunnel log: docker compose logs -f cloudflared"
    fi
    echo "[local]    stop:       npm run local:stop"
  else
    echo "[local]    mode:       native Node processes (Postgres via DATABASE_URL)"
    if [ "$START_BOT" = 1 ]; then
      echo "[local]    bot health: http://127.0.0.1:$BOT_PORT/healthz"
    fi
    if [ "$START_WORKER" = 1 ]; then
      echo "[local]    worker:     running (recovery + trash/activity purge)"
    fi
    echo "[local]    press Ctrl+C to stop everything"
  fi
  echo ""
}

MODE_BACKEND="$BACKEND"

# -----------------------------------------------------------------------------------
# Stop / restart
# -----------------------------------------------------------------------------------
if [ "$MODE" = "stop" ] || [ "$MODE" = "restart" ]; then
  stop_native
  stop_compose
  if [ "$MODE" = "stop" ]; then
    if compose_available; then
      docker compose stop postgres >/dev/null 2>&1 || true
    fi
    echo "[local] stopped."
    exit 0
  fi
fi

# -----------------------------------------------------------------------------------
# Docker Compose mode (default)
# -----------------------------------------------------------------------------------
if [ "$BACKEND" = "compose" ]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "[local] Docker is not installed. Install Docker Desktop, or run native mode: npm run local -- --native" >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "[local] Docker is not running. Start Docker Desktop, then run npm run local again." >&2
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "[local] Docker Compose v2 is required (docker compose)." >&2
    exit 1
  fi
  if [ ! -f .env ]; then
    echo "[local] .env not found. Run: cp .env.example .env" >&2
    echo "[local] then fill in AUTH_SECRET and SEED_* (see README Quick start)." >&2
    exit 1
  fi
  if [ ! -d node_modules ]; then
    echo "[local] node_modules missing — installing dependencies (npm install)..."
    npm install
  fi

  # Only one bot may long-poll the same Telegram token, so a leftover native runner is stopped.
  if any_pid_alive; then
    stop_native
  fi

  STACK_ALREADY_RUNNING=0
  if [ "$MODE" != "restart" ] && compose_any_running; then
    if ! compose_all_running; then
      echo "[local] part of the stack is stopped; restarting it..."
      stop_compose
      sleep 1
    elif [ "$LAN" = 1 ] && ! compose_lan_bound; then
      echo "[local] switching the website to LAN access..."
      stop_compose
      sleep 1
    elif [ "$LAN" != 1 ] && compose_lan_bound; then
      echo "[local] switching the website back to localhost-only access..."
      stop_compose
      sleep 1
    elif wait_for_http "http://127.0.0.1:$APP_PORT/api/health" "website" 5; then
      CURRENT_URL="$(compose_app_base_url)"
      READY=0
      if [ "$TESTING" = 1 ]; then
        if compose_tunnel_running; then
          TUNNEL_URL="$(compose_read_tunnel_url)"
          if [ -n "$TUNNEL_URL" ] && [ "$CURRENT_URL" = "$TUNNEL_URL" ]; then
            READY=1
            APP_BASE_URL="$TUNNEL_URL"
          fi
        fi
      else
        if ! compose_tunnel_running && [ "$CURRENT_URL" = "$APP_BASE_URL" ]; then
          READY=1
        fi
      fi
      if [ "$READY" = 1 ]; then
        echo "[local] already running (Docker Compose)."
        print_ready
        exit 0
      fi
      echo "[local] reconfiguring the running stack..."
      STACK_ALREADY_RUNNING=1
    else
      echo "[local] containers are running but the website is not healthy; recreating them..."
      stop_compose
      sleep 1
    fi
  fi

  if [ "$STACK_ALREADY_RUNNING" = 0 ]; then
    if port_in_use "$APP_PORT"; then
      echo "[local] port $APP_PORT is already in use. Stop the other process or run: npm run local -- --port 3010" >&2
      exit 1
    fi
    if port_in_use "$RABBITMQ_PORT"; then
      echo "[local] RabbitMQ port $RABBITMQ_PORT is already in use. Set RABBITMQ_PORT in .env or stop the other broker." >&2
      exit 1
    fi
    if port_in_use "$RABBITMQ_MANAGEMENT_PORT"; then
      echo "[local] RabbitMQ management port $RABBITMQ_MANAGEMENT_PORT is already in use. Set RABBITMQ_MANAGEMENT_PORT in .env." >&2
      exit 1
    fi
    if port_in_use "$POSTGRES_PORT"; then
      echo "[local] Postgres port $POSTGRES_PORT is already in use. Set POSTGRES_PORT in .env or stop the other Postgres server." >&2
      exit 1
    fi

    SERVICES=(rabbitmq app)
    if [ "$START_WORKER" = 1 ]; then SERVICES+=(worker); fi
    if [ "$START_BOT" = 1 ]; then SERVICES+=(bot); fi

    echo "[local] starting Docker Compose services: ${SERVICES[*]} ..."
    if [ "$BUILD" = 1 ]; then
      docker compose up -d --build "${SERVICES[@]}"
    else
      docker compose up -d "${SERVICES[@]}"
    fi

    echo "[local] waiting for the website to become healthy..."
    if ! wait_for_http "http://127.0.0.1:$APP_PORT/api/health" "website" 120; then
      echo "[local] recent app logs:" >&2
      docker compose logs --tail=60 app >&2 || true
      exit 1
    fi
  fi

  # Testing mode: start cloudflared, discover the temporary public URL, and use it for links.
  TUNNEL_URL=""
  if [ "$TESTING" = 1 ]; then
    if ! compose_tunnel_running; then
      echo "[local] starting Cloudflare Quick Tunnel (testing mode)..."
      docker compose --profile tunnel up -d --force-recreate cloudflared
    fi
    echo "[local] waiting for the tunnel URL..."
    if ! TUNNEL_URL="$(wait_for_tunnel_url 60)"; then
      echo "[local] cloudflared did not print a trycloudflare.com URL. Recent logs:" >&2
      docker compose --profile tunnel logs --tail=80 cloudflared >&2 || true
      exit 1
    fi
    echo "[local] tunnel URL: $TUNNEL_URL"
  elif compose_tunnel_running; then
    echo "[local] stopping Cloudflare tunnel (--no-tunnel)..."
    docker compose --profile tunnel stop cloudflared >/dev/null 2>&1 || true
  fi

  DESIRED_URL="$APP_BASE_URL"
  if [ "$TESTING" = 1 ]; then DESIRED_URL="$TUNNEL_URL"; fi

  CURRENT_URL="$(compose_app_base_url)"
  if [ "$CURRENT_URL" != "$DESIRED_URL" ]; then
    echo "[local] pointing app/worker/bot at $DESIRED_URL ..."
    RECONCILE_SERVICES=(app)
    if [ "$START_WORKER" = 1 ]; then RECONCILE_SERVICES+=(worker); fi
    if [ "$START_BOT" = 1 ]; then RECONCILE_SERVICES+=(bot); fi
    APP_BASE_URL="$DESIRED_URL" docker compose up -d "${RECONCILE_SERVICES[@]}"
    if ! wait_for_http "http://127.0.0.1:$APP_PORT/api/health" "website" 120; then
      echo "[local] recent app logs:" >&2
      docker compose logs --tail=60 app >&2 || true
      exit 1
    fi
  fi
  APP_BASE_URL="$DESIRED_URL"

  if [ "$TESTING" = 1 ]; then
    # A fresh Quick Tunnel can take ~30-60s to register its public connection.
    tunnel_ok=0
    tunnel_i=0
    while [ "$tunnel_i" -lt 90 ]; do
      if http_ok "$TUNNEL_URL/api/health"; then
        tunnel_ok=1
        break
      fi
      tunnel_i=$((tunnel_i + 1))
      sleep 1
    done
    if [ "$tunnel_ok" != 1 ]; then
      echo "[local] warning: $TUNNEL_URL is not responding yet; check: docker compose logs cloudflared" >&2
    fi
  fi

  # Seed only when the database has no accounts yet, or when --seed was requested.
  if [ "$DO_SEED" = 1 ] || ! compose_db_has_users; then
    echo "[local] seeding the local account..."
    docker compose exec -T app npx tsx prisma/seed.ts
  fi

  if [ "$START_BOT" = 1 ]; then
    echo "[local] waiting for the bot to become healthy..."
    local_i=0
    bot_ok=0
    while [ "$local_i" -lt 30 ]; do
      if docker compose exec -T bot curl -fsS http://127.0.0.1:8081/healthz >/dev/null 2>&1; then
        bot_ok=1
        break
      fi
      local_i=$((local_i + 1))
      sleep 1
    done
    if [ "$bot_ok" != 1 ]; then
      echo "[local] bot did not become healthy. Recent logs:" >&2
      docker compose logs --tail=60 bot >&2 || true
      exit 1
    fi
  fi

  print_ready
  echo '[local] The stack is running in the background. Stop it with: npm run local:stop'
  exit 0
fi

# -----------------------------------------------------------------------------------
# Native mode (--native): hot-reload dev server + worker + bot against DATABASE_URL
# (start a local Postgres first, e.g. `docker compose up -d postgres`).
# -----------------------------------------------------------------------------------
if [ -f "$PID_FILE" ] && any_pid_alive; then
  echo "[local] already running (native, pid file: ${PID_FILE#$ROOT/})."
  print_ready
  exit 0
fi
rm -f "$PID_FILE"

# Avoid two bots polling Telegram at once: stop the Compose stack if it is running.
if compose_available; then
  if [ -n "$(docker compose ps --status running -q 2>/dev/null || true)" ]; then
    stop_compose
  fi
fi

command -v node >/dev/null 2>&1 || {
  echo "[local] Node.js is not installed. Install Node.js >= 24.12 first." >&2
  exit 1
}

if [ ! -d node_modules ]; then
  echo "[local] node_modules missing — installing dependencies (npm install)..."
  npm install
fi

if [ ! -f .env ]; then
  echo "[local] .env not found. Run: cp .env.example .env" >&2
  echo "[local] then fill in AUTH_SECRET and SEED_* (see README Quick start)." >&2
  exit 1
fi

if port_in_use "$PORT"; then
  echo "[local] port $PORT is already in use. Stop the other process or run with: npm run local -- --native --port 3005" >&2
  exit 1
fi
if [ "$START_BOT" = 1 ] && port_in_use "$BOT_PORT"; then
  echo "[local] bot port $BOT_PORT is already in use. Stop the other process or set BOT_PORT." >&2
  exit 1
fi

echo "[local] applying pending migrations..."
./node_modules/.bin/prisma migrate deploy

if [ "$DO_SEED" = 1 ]; then
  echo "[local] re-running the seed..."
  ./node_modules/.bin/tsx prisma/seed.ts
else
  echo "[local] ensuring the first account exists..."
  ./node_modules/.bin/tsx prisma/seed.ts --if-empty
fi

PIDS=()
NAMES=()

cleanup() {
  echo "[local] shutting down..."
  stop_native
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

start_process() {
  local name="$1"
  shift
  "$@" &
  local pid=$!
  PIDS+=("$pid")
  NAMES+=("$name")
  echo "$name:$pid" >> "$PID_FILE"
  echo "[local] started $name (pid $pid)"
}

start_process web ./node_modules/.bin/next dev -p "$PORT"
if [ "$START_WORKER" = 1 ]; then
  start_process worker ./node_modules/.bin/tsx scripts/worker.ts
fi
if [ "$START_BOT" = 1 ]; then
  start_process bot ./node_modules/.bin/tsx bot/src/index.ts
fi

echo "[local] waiting for the website and bot to become healthy..."
if ! wait_for_http "http://127.0.0.1:$PORT/api/health" "website" 60; then
  exit 1
fi
if [ "$START_BOT" = 1 ]; then
  if ! wait_for_http "http://127.0.0.1:$BOT_PORT/healthz" "bot" 30; then
    exit 1
  fi
fi

print_ready

# Supervise children: if one dies, shut the rest down and exit non-zero.
# `npm run local -- --stop` removes the pid file first, so that case exits quietly.
while true; do
  if [ ! -f "$PID_FILE" ]; then
    echo "[local] stopped."
    exit 0
  fi
  for i in "${!PIDS[@]}"; do
    if ! pid_alive "${PIDS[$i]}"; then
      echo "[local] ${NAMES[$i]} exited unexpectedly (see its log above)." >&2
      exit 1
    fi
  done
  sleep 2
done
