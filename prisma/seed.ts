/**
 * Creates (or updates) the single personal account.
 *
 * Run with: npm run db:seed
 * Reads SEED_USERNAME / SEED_PASSWORD / SEED_DISPLAY_NAME from .env.
 * The password is only stored as a scrypt hash; nothing is logged.
 */
import "dotenv/config";

import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/server/auth/password";

async function main() {
  const username = process.env.SEED_USERNAME?.trim().toLowerCase() ?? "";
  const password = process.env.SEED_PASSWORD ?? "";
  const displayName = process.env.SEED_DISPLAY_NAME?.trim() || username;

  if (!username || !password) {
    throw new Error(
      "SEED_USERNAME and SEED_PASSWORD must be set in .env before running the seed.",
    );
  }
  if (password.length < 8) {
    throw new Error("SEED_PASSWORD must be at least 8 characters.");
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set.");

  const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: databaseUrl }) });

  try {
    const passwordHash = await hashPassword(password);

    const user = await prisma.user.upsert({
      where: { username },
      update: { displayName, passwordHash },
      create: { username, displayName, passwordHash },
      select: { id: true, username: true, displayName: true },
    });

    console.log(`Seeded user "${user.username}" (${user.displayName}) with id ${user.id}.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
