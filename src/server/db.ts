import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";

/**
 * Single Prisma client for the process.
 *
 * Prisma 7 is Rust-free and needs a driver adapter; we use node-postgres (`pg`) against the
 * deployment Postgres database (local Docker Postgres, Supabase, etc.). The cache on
 * `globalThis` keeps `next dev` hot reloads from opening a new connection pool on every edit.
 */
const globalForPrisma = globalThis as unknown as { savoraPrisma?: PrismaClient };

function createPrismaClient(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and set DATABASE_URL (PostgreSQL).",
    );
  }

  const adapter = new PrismaPg({
    connectionString: url,
    // Serverless instances need small pools; a self-hosted/VPS deployment can raise this.
    max: Number(process.env.PRISMA_PG_POOL_MAX ?? 5),
  });
  return new PrismaClient({ adapter });
}

export const prisma: PrismaClient = globalForPrisma.savoraPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.savoraPrisma = prisma;
}
