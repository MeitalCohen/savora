import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // Enables `prisma db seed` (used by the Docker deployment). `npm run db:seed` runs the
    // same script directly.
    seed: "npx tsx prisma/seed.ts",
  },
  datasource: {
    // Migrations/Prisma CLI use the direct/session connection when one is provided (Supabase
    // needs the direct or session-pooler URL for DDL); runtime code uses DATABASE_URL.
    url: process.env["DIRECT_URL"] || process.env["DATABASE_URL"],
  },
});
