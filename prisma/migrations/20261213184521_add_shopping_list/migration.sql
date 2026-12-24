-- CreateTable
CREATE TABLE "ShoppingListItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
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
    CONSTRAINT "ShoppingListItem_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ShoppingListItem_ownerId_position_idx" ON "ShoppingListItem"("ownerId", "position");

-- CreateIndex
CREATE INDEX "ShoppingListItem_ownerId_isChecked_idx" ON "ShoppingListItem"("ownerId", "isChecked");

-- CreateIndex
CREATE INDEX "ShoppingListItem_recipeId_idx" ON "ShoppingListItem"("recipeId");
