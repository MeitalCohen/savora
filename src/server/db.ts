import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

import { PrismaClient } from "@/generated/prisma/client";

/**
 * Single Prisma client for the process.
 *
 * Prisma 7 is Rust-free and needs a driver adapter; we use better-sqlite3 for the
 * personal SQLite deployment. The cache on `globalThis` keeps `next dev` hot reloads
 * from opening a new connection on every edit.
 */
const globalForPrisma = globalThis as unknown as { recipeLibraryPrisma?: PrismaClient };

function createPrismaClient(): PrismaClient {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and set DATABASE_URL (e.g. file:./prisma/dev.db).",
    );
  }

  const adapter = new PrismaBetterSqlite3({ url });
  return new PrismaClient({ adapter });
}

export const prisma: PrismaClient = globalForPrisma.recipeLibraryPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.recipeLibraryPrisma = prisma;
}
