# syntax=docker/dockerfile:1

# Debian (glibc) base: better-sqlite3 ships prebuilt binaries here, so no compiler is needed.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# `npm ci` runs the postinstall hook (`prisma generate`), which needs the schema to exist.
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY prisma7.config.ts ./
RUN npm ci

FROM node:24-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Every route is dynamic, so the build never queries the database — but Next still loads the
# route modules, and `src/server/db.ts` deliberately fails fast when DATABASE_URL is missing.
# A throwaway build-time value keeps that guard intact for the runtime container.
ENV DATABASE_URL=file:/tmp/next-build.db
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

# The Prisma CLI stays installed on purpose: the container applies pending migrations on
# start (`prisma migrate deploy`), which keeps the Pi deployment a one-command update.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
# `prisma db seed` and the import worker import from src/**, so keep the sources at runtime.
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/prisma7.config.ts ./prisma7.config.ts
COPY --from=builder /app/package.json ./package.json

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["sh", "-c", "npx prisma migrate deploy && npx next start -p 3000 -H 0.0.0.0"]
