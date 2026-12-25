#!/usr/bin/env bash
# Runs ON the deployment host. .github/workflows/deploy.yml calls this over SSH after CI passes.
#
# Required in the environment:
#   DEPLOY_SHA  exact commit to deploy (set by the workflow)
# The host needs: git, Docker Engine + Compose plugin, curl, and a checkout of this repository
# with a production .env in its root (see docs/DEPLOYMENT.md).
set -euo pipefail

cd "$(dirname "$0")/.."

: "${DEPLOY_SHA:?DEPLOY_SHA is required}"

if [ ! -f .env ]; then
  echo "ERROR: .env is missing in $(pwd). Create it from .env.example first." >&2
  exit 1
fi

echo "==> Deploying commit $DEPLOY_SHA"
git fetch --prune origin
git checkout --force --detach "$DEPLOY_SHA"

# Take a consistent backup before containers or migrations are replaced.
if docker compose ps --status running --services 2>/dev/null | grep -qx app; then
  echo "==> Backing up the database"
  bash scripts/backup-db.sh
fi

echo "==> Building the image"
docker compose build

echo "==> Running production preflight"
docker compose run --rm --no-deps app node scripts/preflight-deploy.mjs

echo "==> Starting the stack"
docker compose up -d --remove-orphans --force-recreate

app_port="$(sed -n 's/^APP_PORT=//p' .env | tail -n 1 | tr -d "\"'" || true)"
app_port="${app_port:-3000}"
echo "==> Waiting for health on 127.0.0.1:${app_port}"
for _attempt in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${app_port}/api/health" >/dev/null; then
    echo "==> Healthy"
    docker image prune -f >/dev/null || true
    exit 0
  fi
  sleep 2
done

echo "ERROR: app did not become healthy after 60s" >&2
docker compose ps >&2 || true
exit 1
