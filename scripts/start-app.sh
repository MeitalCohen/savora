#!/bin/sh
# Container entrypoint for the Savora app service.
#
#   1. Apply committed Prisma migrations to the shared Postgres database.
#   2. Create the first admin from SEED_* ONLY when the database has no accounts yet, so
#      restarts and rebuilds never reset an existing password or sign sessions out.
#   3. Start the Next.js production server.
#
# A fresh deployment therefore initializes its data on first `docker compose up`, and a
# repeated `docker compose up -d --build` is always safe.
#
# Direct node_modules/.bin paths (not npx) keep startup offline and avoid npm update notices.
set -eu

./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/tsx prisma/seed.ts --if-empty

exec ./node_modules/.bin/next start -p "${PORT:-3000}" -H 0.0.0.0
