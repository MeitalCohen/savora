-- AlterTable
ALTER TABLE "Recipe" ADD COLUMN "deletedAt" DATETIME;

-- CreateIndex
CREATE INDEX "Recipe_ownerId_deletedAt_idx" ON "Recipe"("ownerId", "deletedAt");

-- CreateIndex
CREATE INDEX "Recipe_deletedAt_idx" ON "Recipe"("deletedAt");
