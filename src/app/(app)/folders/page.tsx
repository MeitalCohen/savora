import type { Metadata } from "next";
import Link from "next/link";

import { AddRecipesToCategoryDialog } from "@/components/add-recipes-to-category-dialog";
import { NewCategoryDialog, RenameCategoryDialog } from "@/components/category-dialog";
import { DeleteCategoryDialog } from "@/components/delete-category-dialog";
import { ShareCategoryDialog } from "@/components/share-category-dialog";
import { TreeBranch } from "@/components/tree-branch";
import {
  buildCategoryTree,
  descendantCategoryIds,
  type CategoryTreeItem,
} from "@/lib/categories";
import { categoryColor } from "@/lib/category-colors";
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
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.categories.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{he.categories.subtitle}</p>
          <p className="mt-1 text-xs text-muted">{he.categories.count(categories.length)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="btn-ghost">
            {he.recipe.backToLibrary}
          </Link>
          <NewCategoryDialog categories={categories} />
        </div>
      </header>

      <p className="rounded-xl border border-line bg-paper px-4 py-3 text-xs leading-relaxed text-muted">
        {he.categories.moveExistingHint}
      </p>

      {categories.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">{he.categories.emptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{he.categories.emptyBody}</p>
          <NewCategoryDialog
            categories={categories}
            label={he.categories.emptyAction}
            triggerClassName="btn-primary mt-2"
          />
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
      {nodes.map((node) => (
        <TreeBranch
          key={node.id}
          summary={
            <CategoryCard
              category={node}
              allCategories={allCategories}
              recipeChoices={recipeChoices}
              shares={sharesByCategory.get(node.id) ?? []}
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
      ))}
    </ul>
  );
}

function CategoryCard({
  category,
  allCategories,
  recipeChoices,
  shares,
}: {
  category: CategoryDto;
  allCategories: CategoryDto[];
  recipeChoices: RecipeChoiceDto[];
  shares: CategoryShareDto[];
}) {
  const subtreeIds = descendantCategoryIds(allCategories, category.id);
  const addableRecipes = recipeChoices.filter(
    (recipe) => recipe.categoryId === null || !subtreeIds.has(recipe.categoryId),
  );
  const folderColor = categoryColor(category.id);

  return (
    <article className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-line bg-surface px-3 py-2 shadow-[var(--shadow-card)]">
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-lg"
        style={{ color: folderColor.color, backgroundColor: folderColor.soft }}
      >
        <FolderIcon className="size-4" />
      </span>

      <Link href={`/?category=${category.id}`} className="min-w-0 max-w-full">
        <h2
          className="break-words text-sm font-semibold leading-snug underline underline-offset-2 hover:brightness-90"
          style={{ color: folderColor.color, textDecorationColor: folderColor.border }}
        >
          {category.name}
        </h2>
      </Link>

      <span className="text-[11px] text-muted">
        {he.categories.recipesLabel(category.recipeCount)}
      </span>

      {category.subfolderCount > 0 ? (
        <span className="text-[11px] text-muted">
          · {he.categories.subfoldersLabel(category.subfolderCount)} ·{" "}
          {he.categories.includingSubfolders(category.subtreeRecipeCount)}
        </span>
      ) : null}

      {shares.length > 0 ? (
        <span className="chip bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
          {he.categories.sharedWithCount(shares.length)}
        </span>
      ) : null}

      <div className="ms-auto flex flex-wrap items-center gap-0.5">
        <Link
          href={`/recipes/new?category=${category.id}`}
          className={ICON_TRIGGER_CLASS}
          aria-label={`${he.categories.addRecipe}: ${category.name}`}
          title={`${he.categories.addRecipe}: ${category.name}`}
        >
          <PlusIcon className="size-4" />
        </Link>
        <AddRecipesToCategoryDialog
          category={category}
          recipes={addableRecipes}
          trigger={<ListPlusIcon className="size-4" />}
          triggerClassName={ICON_TRIGGER_CLASS}
        />
        <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
        <NewCategoryDialog
          categories={allCategories}
          parentId={category.id}
          label={he.categories.newSubfolder}
          trigger={<FolderPlusIcon className="size-4" />}
          triggerClassName={ICON_TRIGGER_CLASS}
        />
        <RenameCategoryDialog
          category={category}
          trigger={<PencilIcon className="size-4" />}
          triggerClassName={ICON_TRIGGER_CLASS}
        />
        <ShareCategoryDialog
          category={category}
          shares={shares}
          trigger={<ShareIcon className="size-4" />}
          triggerClassName={ICON_TRIGGER_CLASS}
        />
        <DeleteCategoryDialog category={category} categories={allCategories} />
      </div>
    </article>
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
      {nodes.map((node) => (
        <TreeBranch
          key={node.id}
          summary={
            <SharedCategoryCard
              category={node}
              allSharedCategories={allSharedCategories}
              recipeChoices={recipeChoices}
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
      ))}
    </ul>
  );
}

function SharedCategoryCard({
  category,
  allSharedCategories,
  recipeChoices,
}: {
  category: SharedCategoryDto;
  allSharedCategories: SharedCategoryDto[];
  recipeChoices: RecipeChoiceDto[];
}) {
  const subtreeIds = descendantCategoryIds(allSharedCategories, category.id);
  const addableRecipes = recipeChoices.filter(
    (recipe) => recipe.categoryId === null || !subtreeIds.has(recipe.categoryId),
  );
  const folderColor = categoryColor(category.id);

  return (
    <article
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-s-4 border-line bg-surface px-3 py-2 shadow-[var(--shadow-card)]"
      style={{ borderInlineStartColor: folderColor.border }}
    >
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-lg"
        style={{ color: folderColor.color, backgroundColor: folderColor.soft }}
      >
        <FolderIcon className="size-4" />
      </span>

      <Link href={`/?category=${category.id}`} className="min-w-0 max-w-full">
        <h2
          className="break-words text-sm font-semibold leading-snug underline underline-offset-2 hover:brightness-90"
          style={{ color: folderColor.color, textDecorationColor: folderColor.border }}
        >
          {category.name}
        </h2>
      </Link>

      <span className="chip bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
        {he.categories.sharedBadge}
      </span>
      <span className="text-[11px] text-muted">
        {he.categories.sharedBy(category.owner.displayName)}
      </span>
      <span className="text-[11px] text-muted">
        · {he.categories.recipesLabel(category.recipeCount)}
      </span>

      {category.subfolderCount > 0 ? (
        <span className="text-[11px] text-muted">
          · {he.categories.subfoldersLabel(category.subfolderCount)} ·{" "}
          {he.categories.includingSubfolders(category.subtreeRecipeCount)}
        </span>
      ) : null}

      <div className="ms-auto flex flex-wrap items-center gap-0.5">
        <Link
          href={`/recipes/new?category=${category.id}`}
          className={ICON_TRIGGER_CLASS}
          aria-label={`${he.categories.addRecipe}: ${category.name}`}
          title={`${he.categories.addRecipe}: ${category.name}`}
        >
          <PlusIcon className="size-4" />
        </Link>
        <AddRecipesToCategoryDialog
          category={category}
          recipes={addableRecipes}
          trigger={<ListPlusIcon className="size-4" />}
          triggerClassName={ICON_TRIGGER_CLASS}
        />
      </div>
    </article>
  );
}

const ICON_TRIGGER_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-accent";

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

function ListPlusIcon({ className }: { className?: string }) {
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
      <path d="M8 6.5h12M8 12h7M8 17.5h4M4 6.5h.01M4 12h.01M4 17.5h.01M18.5 14v6M15.5 17h6" />
    </svg>
  );
}

function FolderPlusIcon({ className }: { className?: string }) {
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
      <path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V6.5ZM12 11v5M9.5 13.5h5" />
    </svg>
  );
}

function PencilIcon({ className }: { className?: string }) {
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
      <path d="m4 20 4.2-1 10.6-10.6a2 2 0 0 0 0-2.8l-.4-.4a2 2 0 0 0-2.8 0L5 15.8 4 20ZM14 6.8l3.2 3.2" />
    </svg>
  );
}

function ShareIcon({ className }: { className?: string }) {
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
      <circle cx="18" cy="5.5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="18.5" r="2.5" />
      <path d="m8.2 10.8 7.6-3.9M8.2 13.2l7.6 3.9" />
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
