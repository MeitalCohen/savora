-- Named shopping lists.
--
-- Before this migration an owner had exactly one implicit list. Existing items are attached to a
-- generated "legacy" list per owner (only for owners that actually had items), so no shopping data
-- is lost and no empty list is invented for everyone else.

-- CreateTable
CREATE TABLE "ShoppingList" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ShoppingList_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Backfill: one list per owner that already has shopping items.
-- The owner id must come from the items subquery: a double-quoted name that is not a column of
-- "User" would be read by SQLite as a string literal.
INSERT INTO "ShoppingList" ("id", "ownerId", "name", "createdAt", "updatedAt")
SELECT 'legacy-' || legacy."ownerId", legacy."ownerId", 'רשימת הקניות שלי', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "ownerId" FROM "ShoppingListItem") AS legacy
JOIN "User" AS owner ON owner."id" = legacy."ownerId";

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ShoppingListItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "recipeId" TEXT,
    "recipeTitle" TEXT,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL,
    "unit" TEXT,
    "originalQuantityText" TEXT,
    "notes" TEXT,
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "isChecked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ShoppingListItem_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ShoppingListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ShoppingList" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ShoppingListItem_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ShoppingListItem" ("createdAt", "id", "isChecked", "isOptional", "listId", "name", "notes", "originalQuantityText", "ownerId", "position", "quantity", "recipeId", "recipeTitle", "unit", "updatedAt")
SELECT "createdAt", "id", "isChecked", "isOptional", 'legacy-' || "ownerId", "name", "notes", "originalQuantityText", "ownerId", "position", "quantity", "recipeId", "recipeTitle", "unit", "updatedAt"
FROM "ShoppingListItem";
DROP TABLE "ShoppingListItem";
ALTER TABLE "new_ShoppingListItem" RENAME TO "ShoppingListItem";
CREATE INDEX "ShoppingListItem_listId_position_idx" ON "ShoppingListItem"("listId", "position");
CREATE INDEX "ShoppingListItem_ownerId_isChecked_idx" ON "ShoppingListItem"("ownerId", "isChecked");
CREATE INDEX "ShoppingListItem_recipeId_idx" ON "ShoppingListItem"("recipeId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "ShoppingList_ownerId_createdAt_idx" ON "ShoppingList"("ownerId", "createdAt");
