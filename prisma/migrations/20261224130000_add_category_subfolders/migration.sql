-- DropIndex
DROP INDEX "RecipeCategory_ownerId_name_key";

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_RecipeCategory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RecipeCategory_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RecipeCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "RecipeCategory" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_RecipeCategory" ("createdAt", "id", "name", "ownerId", "updatedAt") SELECT "createdAt", "id", "name", "ownerId", "updatedAt" FROM "RecipeCategory";
DROP TABLE "RecipeCategory";
ALTER TABLE "new_RecipeCategory" RENAME TO "RecipeCategory";
CREATE INDEX "RecipeCategory_ownerId_idx" ON "RecipeCategory"("ownerId");
CREATE INDEX "RecipeCategory_ownerId_parentId_idx" ON "RecipeCategory"("ownerId", "parentId");
CREATE UNIQUE INDEX "RecipeCategory_ownerId_parentId_name_key" ON "RecipeCategory"("ownerId", "parentId", "name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
