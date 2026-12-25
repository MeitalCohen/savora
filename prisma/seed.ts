/**
 * Creates (or updates) the bootstrap admin account.
 *
 * Run with: npm run db:seed
 * Reads SEED_USERNAME / SEED_EMAIL / SEED_PASSWORD / SEED_DISPLAY_NAME from .env.
 * The password is only stored as a scrypt hash; nothing is logged.
 *
 * `--if-empty` (or SEED_IF_EMPTY=1) makes the seed a first-run initializer: if any account
 * already exists it exits successfully without touching it. The container entrypoint uses this
 * so every start/rebuild applies migrations and creates the first admin once, without resetting
 * an existing password or signing users out on restart.
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/server/auth/password";
import { emailSchema } from "../src/server/auth/schema";
import { isPlaceholderSecret } from "../src/server/auth/secret";

async function main() {
  const onlyIfEmpty =
    process.argv.includes("--if-empty") || process.env.SEED_IF_EMPTY === "1";

  const databaseUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL (or DIRECT_URL) is not set.");

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });

  try {
    if (onlyIfEmpty) {
      const existingUsers = await prisma.user.count();
      if (existingUsers > 0) {
        console.log(
          `Database already has ${existingUsers} account(s); skipping first-run seed.`,
        );
        return;
      }
    }

    const username = process.env.SEED_USERNAME?.trim().toLowerCase() ?? "";
    const password = process.env.SEED_PASSWORD ?? "";
    const displayName = process.env.SEED_DISPLAY_NAME?.trim() || username;
    // Fall back to a local-only address so an existing .env keeps working; set SEED_EMAIL for a
    // real address you can actually receive mail at (not required — email is never verified).
    const rawEmail = process.env.SEED_EMAIL?.trim() || `${username}@local.invalid`;
    const emailResult = emailSchema.safeParse(rawEmail);

    if (!username || !password) {
      throw new Error(
        "SEED_USERNAME and SEED_PASSWORD must be set in .env before running the seed.",
      );
    }
    if (!emailResult.success) {
      throw new Error("SEED_EMAIL must be a valid email address.");
    }
    const email = emailResult.data;
    if (password.length < 8) {
      throw new Error("SEED_PASSWORD must be at least 8 characters.");
    }
    if (isPlaceholderSecret(password)) {
      throw new Error("SEED_PASSWORD must be a real password, not the .env.example placeholder.");
    }

    const passwordHash = await hashPassword(password);

    const user = await prisma.user.upsert({
      where: { username },
      // The seeded account is the first site admin (it can manage users and view activity).
      // Re-seeding resets the password, so bump the session version to revoke existing sessions.
      update: {
        email,
        displayName,
        passwordHash,
        isAdmin: true,
        sessionVersion: { increment: 1 },
      },
      create: { username, email, displayName, passwordHash, isAdmin: true },
      select: { id: true, username: true, email: true, displayName: true },
    });

    console.log(
      `Seeded user "${user.username}" (${user.email}, ${user.displayName}) with id ${user.id}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
