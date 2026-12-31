import type { Metadata } from "next";

import { CategoryAddDialog } from "@/components/category-add-dialog";
import { FolderMenu } from "@/components/folder-menu";
import { FoldersHeaderActions } from "@/components/folders-header-actions";
import { TreeBranch } from "@/components/tree-branch";
import {
  buildCategoryTree,
  descendantCategoryIds,
  type CategoryTreeItem,
} from "@/lib/categories";
import { categoryColor } from "@/lib/category-colors";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import {
  listCategories,
  listCategorySharesForOwner,
  listSharedCategories,
  type CategoryDto,
  type CategoryShareDto,
  type SharedCategoryDto,
} from "@/server/categories/service";
import { listRecipeChoices, type RecipeChoiceDto } from "@/server/recipes/service";

export const metadata: Metadata = { title: he.categories.title };

export default async function CategoriesPage() {
  const user = await requireUser();
  const [categories, sharedCategories, recipeChoices, shares] = await Promise.all([
    listCategories(user.id),
    listSharedCategories(user.id),
    listRecipeChoices(user.id),
    listCategorySharesForOwner(user.id),
  ]);
  const tree = buildCategoryTree(categories);
  const sharedTree = buildCategoryTree(sharedCategories);

  const sharesByCategory = new Map<string, CategoryShareDto[]>();
  for (const share of shares) {
    const list = sharesByCategory.get(share.categoryId) ?? [];
    list.push(share);
    sharesByCategory.set(share.categoryId, list);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-ink sm:text-3xl">{he.categories.title}</h1>
        <p className="text-sm text-muted">{he.categories.subtitle}</p>
        <p className="mt-1 text-xs text-muted">{he.categories.count(categories.length)}</p>
      </header>

      <FoldersHeaderActions categories={categories} />

      {categories.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">{he.categories.emptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{he.categories.emptyBody}</p>
        </div>
      ) : (
        <CategoryTree
          nodes={tree}
          allCategories={categories}
          recipeChoices={recipeChoices}
          sharesByCategory={sharesByCategory}
        />
      )}

      {sharedCategories.length > 0 ? (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="section-title">{he.categories.sharedSectionTitle}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              {he.categories.sharedSectionHint}
            </p>
          </div>
          <SharedCategoryTree
            nodes={sharedTree}
            allSharedCategories={sharedCategories}
            recipeChoices={recipeChoices}
          />
        </section>
      ) : null}
    </div>
  );
}

/** Recursive owned folder tree: each level is indented with a colored rail under its parent. */
function CategoryTree({
  nodes,
  allCategories,
  recipeChoices,
  sharesByCategory,
}: {
  nodes: CategoryTreeItem<CategoryDto>[];
  allCategories: CategoryDto[];
  recipeChoices: RecipeChoiceDto[];
  sharesByCategory: Map<string, CategoryShareDto[]>;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {nodes.map((node) => {
        const shares = sharesByCategory.get(node.id) ?? [];
        const addableRecipes = addableRecipesFor(node.id, allCategories, recipeChoices);

        return (
          <TreeBranch
            key={node.id}
            href={`/?category=${node.id}`}
            label={`${he.categories.openRecipes}: ${node.name}`}
            depth={node.depth}
            summary={
              <CategorySummary
                category={node}
                depth={node.depth}
                shares={shares}
                allCategories={allCategories}
                addableRecipes={addableRecipes}
              />
            }
          >
            {node.children.length > 0 ? (
              <CategoryTree
                nodes={node.children}
                allCategories={allCategories}
                recipeChoices={recipeChoices}
                sharesByCategory={sharesByCategory}
              />
            ) : undefined}
          </TreeBranch>
        );
      })}
    </ul>
  );
}

function CategorySummary({
  category,
  depth,
  shares,
  allCategories,
  addableRecipes,
}: {
  category: CategoryDto;
  depth: number;
  shares: CategoryShareDto[];
  allCategories: CategoryDto[];
  addableRecipes: RecipeChoiceDto[];
}) {
  const folderColor = categoryColor(category.id);
  const isNested = depth > 0;

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        className={cn(
          "flex shrink-0 items-center justify-center",
          isNested ? "size-9 rounded-lg" : "size-10 rounded-xl",
        )}
        style={{ color: folderColor.color, backgroundColor: folderColor.soft }}
      >
        <FolderIcon className={isNested ? "size-4" : "size-5"} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2
            className={cn(
              "break-words font-semibold leading-snug text-ink",
              isNested ? "text-sm" : "text-base",
            )}
          >
            {category.name}
          </h2>
          {shares.length > 0 ? (
            <span
              className="chip gap-1 bg-accent-soft px-2 py-0.5 text-[10px] text-accent"
              title={he.categories.sharedWithCount(shares.length)}
            >
              <PeopleIcon className="size-3.5" />
              <span>{he.categories.sharedBadge}</span>
            </span>
          ) : null}
        </div>

        <p className="mt-0.5 text-xs leading-relaxed text-muted">
          {he.categories.recipesLabel(category.recipeCount)}
          {category.subfolderCount > 0 ? (
            <>
              {" · "}
              {he.categories.subfoldersLabel(category.subfolderCount)}
              {" · "}
              {he.categories.totalRecipesLabel(category.subtreeRecipeCount)}
            </>
          ) : null}
        </p>
      </div>

      <FolderMenu
        category={category}
        allCategories={allCategories}
        recipeChoices={addableRecipes}
        shares={shares}
      />
    </div>
  );
}

/** Recursive read-only tree of folders other users shared with the signed-in user. */
function SharedCategoryTree({
  nodes,
  allSharedCategories,
  recipeChoices,
}: {
  nodes: CategoryTreeItem<SharedCategoryDto>[];
  allSharedCategories: SharedCategoryDto[];
  recipeChoices: RecipeChoiceDto[];
}) {
  return (
    <ul className="flex flex-col gap-2">
      {nodes.map((node) => {
        const addableRecipes = addableRecipesFor(
          node.id,
          allSharedCategories,
          recipeChoices,
        );

        return (
          <TreeBranch
            key={node.id}
            href={`/?category=${node.id}`}
            label={`${he.categories.openRecipes}: ${node.name}`}
            depth={node.depth}
            summary={
              <SharedCategorySummary
                category={node}
                depth={node.depth}
                addableRecipes={addableRecipes}
              />
            }
          >
            {node.children.length > 0 ? (
              <SharedCategoryTree
                nodes={node.children}
                allSharedCategories={allSharedCategories}
                recipeChoices={recipeChoices}
              />
            ) : undefined}
          </TreeBranch>
        );
      })}
    </ul>
  );
}

function SharedCategorySummary({
  category,
  depth,
  addableRecipes,
}: {
  category: SharedCategoryDto;
  depth: number;
  addableRecipes: RecipeChoiceDto[];
}) {
  const folderColor = categoryColor(category.id);
  const isNested = depth > 0;

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        className={cn(
          "flex shrink-0 items-center justify-center",
          isNested ? "size-9 rounded-lg" : "size-10 rounded-xl",
        )}
        style={{ color: folderColor.color, backgroundColor: folderColor.soft }}
      >
        <FolderIcon className={isNested ? "size-4" : "size-5"} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2
            className={cn(
              "break-words font-semibold leading-snug text-ink",
              isNested ? "text-sm" : "text-base",
            )}
          >
            {category.name}
          </h2>
          <span className="chip gap-1 bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
            <PeopleIcon className="size-3.5" />
            <span>{he.categories.sharedBadge}</span>
          </span>
        </div>

        <p className="mt-0.5 text-xs leading-relaxed text-muted">
          {he.categories.sharedBy(category.owner.displayName)}
          {" · "}
          {he.categories.recipesLabel(category.recipeCount)}
          {category.subfolderCount > 0 ? (
            <>
              {" · "}
              {he.categories.subfoldersLabel(category.subfolderCount)}
              {" · "}
              {he.categories.totalRecipesLabel(category.subtreeRecipeCount)}
            </>
          ) : null}
        </p>
      </div>

      <CategoryAddDialog
        category={category}
        recipes={addableRecipes}
        trigger={
          <>
            <PlusIcon className="size-4" />
            <span>{he.categories.addRecipes}</span>
          </>
        }
        triggerClassName="relative z-20 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted transition-colors hover:bg-paper hover:text-accent"
      />
    </div>
  );
}

function addableRecipesFor(
  categoryId: string,
  categories: { id: string; name: string; parentId: string | null }[],
  recipeChoices: RecipeChoiceDto[],
): RecipeChoiceDto[] {
  const subtreeIds = descendantCategoryIds(categories, categoryId);
  return recipeChoices.filter(
    (recipe) => recipe.categoryId === null || !subtreeIds.has(recipe.categoryId),
  );
}

function PeopleIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0M16 5.2a3 3 0 0 1 0 5.6M17.5 14.4a5 5 0 0 1 3 4.6" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function FolderIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V6.5Z" />
    </svg>
  );
}
