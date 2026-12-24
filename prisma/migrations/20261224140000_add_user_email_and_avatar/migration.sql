-- Add the sign-in email (required, unique) and the optional emoji avatar.
--
-- Existing rows predate email login, so they get a deterministic placeholder address derived
-- from the username (`<username>@local.invalid`). The seeded account gets its real address on
-- the next `npm run db:seed`; a signed-in user can change it from the profile page.
-- SQLite cannot add a NOT NULL UNIQUE column in place, so the table is rebuilt.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "avatar" TEXT,
    "passwordHash" TEXT NOT NULL,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "disabledAt" DATETIME,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_User" (
    "id", "username", "email", "displayName", "avatar", "passwordHash",
    "isAdmin", "disabledAt", "sessionVersion", "createdAt"
)
SELECT
    "id",
    "username",
    lower("username") || '@local.invalid',
    "displayName",
    NULL,
    "passwordHash",
    "isAdmin",
    "disabledAt",
    "sessionVersion",
    "createdAt"
FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
