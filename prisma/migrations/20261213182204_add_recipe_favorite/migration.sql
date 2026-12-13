-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Recipe" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT NOT NULL DEFAULT 'he',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "prepTimeMinutes" INTEGER,
    "cookTimeMinutes" INTEGER,
    "totalTimeMinutes" INTEGER,
    "servings" DECIMAL,
    "servingsText" TEXT,
    "difficulty" TEXT,
    "notes" TEXT,
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "extractionJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Recipe_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Recipe" ("cookTimeMinutes", "createdAt", "description", "difficulty", "extractionJson", "id", "language", "notes", "ownerId", "prepTimeMinutes", "servings", "servingsText", "status", "title", "totalTimeMinutes", "updatedAt") SELECT "cookTimeMinutes", "createdAt", "description", "difficulty", "extractionJson", "id", "language", "notes", "ownerId", "prepTimeMinutes", "servings", "servingsText", "status", "title", "totalTimeMinutes", "updatedAt" FROM "Recipe";
DROP TABLE "Recipe";
ALTER TABLE "new_Recipe" RENAME TO "Recipe";
CREATE INDEX "Recipe_ownerId_updatedAt_idx" ON "Recipe"("ownerId", "updatedAt");
CREATE INDEX "Recipe_ownerId_status_idx" ON "Recipe"("ownerId", "status");
CREATE INDEX "Recipe_ownerId_isFavorite_idx" ON "Recipe"("ownerId", "isFavorite");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
