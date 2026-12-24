-- Folder names are unique per owner across all folders (including subfolders), not just per parent.
-- DropIndex
DROP INDEX "RecipeCategory_ownerId_parentId_name_key";

-- CreateIndex
CREATE UNIQUE INDEX "RecipeCategory_ownerId_name_key" ON "RecipeCategory"("ownerId", "name");
