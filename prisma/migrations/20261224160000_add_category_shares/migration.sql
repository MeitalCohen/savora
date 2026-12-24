-- CreateTable
CREATE TABLE "CategoryShare" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "categoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "includeSubfolders" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CategoryShare_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RecipeCategory" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CategoryShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "CategoryShare_categoryId_userId_key" ON "CategoryShare"("categoryId", "userId");

-- CreateIndex
CREATE INDEX "CategoryShare_userId_idx" ON "CategoryShare"("userId");
