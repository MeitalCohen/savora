import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { AddRecipesToCategoryDialog } from "@/components/add-recipes-to-category-dialog";
import { LibraryPageSizeSelect } from "@/components/library-page-size-select";
import { NumberedPagination } from "@/components/numbered-pagination";
import { RecipeCard } from "@/components/recipe-card";
import { RecipePicker } from "@/components/recipe-picker";
import {
  ALL_CATEGORIES_FILTER,
  descendantCategoryIds,
  UNCATEGORIZED_FILTER,
} from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import {
  LIBRARY_DEFAULT_PAGE_SIZE,
  LIBRARY_PAGE_SIZE_COOKIE,
  isLibraryPageSize,
} from "@/lib/library-pagination";
import { requireUser } from "@/server/auth/current-user";
import { listCategoryOptions } from "@/server/categories/service";
import {
  OUTCOME_FILTERS,
  SORT_OPTIONS,
  parseLibraryQuery,
} from "@/server/recipes/schema";
import { TrashIcon } from "@/components/confirm-action-button";
import {
  countRecipes,
  countTrashedRecipes,
  listRecipeChoices,
  listRecipesPage,
} from "@/server/recipes/service";

export const metadata: Metadata = { title: he.library.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Shared id: the selection bar owns the form, the cards' checkboxes submit into it by attribute. */
const SELECTION_FORM_ID = "recipe-selection";

export default async function LibraryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const query = parseLibraryQuery(params);

  // Remember the chosen page size between visits when the URL does not carry one.
  if (params.pageSize === undefined) {
    const saved = Number.parseInt(
      (await cookies()).get(LIBRARY_PAGE_SIZE_COOKIE)?.value ?? "",
      10,
    );
    if (isLibraryPageSize(saved)) query.pageSize = saved;
  }

  const [pageData, totalRecipes, trashedCount, categories] = await Promise.all([
    listRecipesPage(user.id, query),
    countRecipes(user.id),
    countTrashedRecipes(user.id),
    listCategoryOptions(user.id),
  ]);
  const recipes = pageData.items;

  const hasFilters =
    query.q !== "" ||
    query.outcome !== "all" ||
    query.favorites ||
    query.category !== ALL_CATEGORIES_FILTER;
  const activeCategory =
    query.category !== ALL_CATEGORIES_FILTER && query.category !== UNCATEGORIZED_FILTER
      ? (categories.find((category) => category.id === query.category) ?? null)
      : null;
  const isLibraryEmpty = totalRecipes === 0 && pageData.total === 0;
  const favoritesEmpty = query.favorites && pageData.total === 0;
  // A folder view with no search/filters applied yet: invite the user to file a recipe there.
  const emptyCategory =
    activeCategory !== null &&
    pageData.total === 0 &&
    query.q === "" &&
    query.outcome === "all" &&
    !query.favorites
      ? activeCategory
      : null;

  // Folder view only: recipes outside the folder's subtree are available to file into it.
  const activeCategorySubtree = activeCategory
    ? descendantCategoryIds(categories, activeCategory.id)
    : new Set<string>();
  const addableRecipes = activeCategory
    ? (await listRecipeChoices(user.id)).filter(
        (recipe) =>
          recipe.categoryId === null || !activeCategorySubtree.has(recipe.categoryId),
      )
    : [];

  /** Pagination links keep the current filters and page size, dropping page 1's param. */
  const buildPageHref = (page: number): string => {
    const next = new URLSearchParams();
    if (query.q) next.set("q", query.q);
    if (query.outcome !== "all") next.set("outcome", query.outcome);
    if (query.sort !== "newest") next.set("sort", query.sort);
    if (query.favorites) next.set("favorites", "1");
    if (query.category !== ALL_CATEGORIES_FILTER) next.set("category", query.category);
    if (query.pageSize !== LIBRARY_DEFAULT_PAGE_SIZE) {
      next.set("pageSize", String(query.pageSize));
    }
    if (page > 1) next.set("page", String(page));
    const search = next.toString();
    return search ? `/?${search}` : "/";
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {activeCategory ? (
            <p className="mb-1 flex items-center gap-1.5 text-xs text-muted">
              <Link href="/folders" className="hover:text-accent">
                {he.categories.title}
              </Link>
              <span aria-hidden="true">/</span>
              <span>{activeCategory.name}</span>
            </p>
          ) : null}
          <h1 className="text-2xl font-semibold text-ink">
            {activeCategory ? activeCategory.name : he.library.title}
          </h1>
          <p className="mt-1 text-sm text-muted">{he.library.count(pageData.total)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {trashedCount > 0 ? (
            <Link href="/trash" className="btn-ghost">
              <TrashIcon className="size-4" />
              {he.trash.countLabel(trashedCount)}
            </Link>
          ) : null}
          <Link href="/folders" className="btn-secondary">
            {he.nav.categories}
          </Link>
          {activeCategory ? (
            <>
              <AddRecipesToCategoryDialog
                category={activeCategory}
                recipes={addableRecipes}
                triggerClassName="btn-secondary"
              />
              <Link
                href={`/recipes/new?category=${activeCategory.id}`}
                className="btn-primary"
              >
                {he.library.newInCategory}
              </Link>
            </>
          ) : (
            <Link href="/recipes/new" className="btn-primary">
              {he.nav.newRecipe}
            </Link>
          )}
        </div>
      </header>

      {/* Keyed by the active query: these inputs are uncontrolled, so without a remount a
          client-side navigation (e.g. the ★ nav shortcut) would keep stale values visible
          while the list below is already filtered. */}
      <form
        // Unique keys per sibling: the form and the picker used to share one key, which made
        // React treat them as duplicates and drop/duplicate children on navigation.
        key={`filters-${query.q}|${query.outcome}|${query.sort}|${query.favorites}|${query.category}|${query.pageSize}`}
        method="get"
        className="card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <div className="min-w-0 flex-1 sm:min-w-48">
          <label className="label" htmlFor="q">
            {he.library.searchLabel}
          </label>
          <input
            id="q"
            name="q"
            type="search"
            className="field"
            defaultValue={query.q}
            placeholder={he.library.searchPlaceholder}
            maxLength={200}
          />
        </div>

        {/* Two columns on phones; on wider screens the wrapper dissolves into the flex row. */}
        <div className="grid grid-cols-2 gap-3 sm:contents">
          <div>
            <label className="label" htmlFor="category">
              {he.library.categoryLabel}
            </label>
            <select id="category" name="category" className="field" defaultValue={query.category}>
              <option value={ALL_CATEGORIES_FILTER}>{he.library.allCategories}</option>
              <option value={UNCATEGORIZED_FILTER}>{he.library.uncategorized}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.isShared
                    ? `${category.label} — ${
                        category.sharedBy
                          ? he.categories.sharedBy(category.sharedBy)
                          : he.categories.sharedBadge
                      }`
                    : category.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="outcome">
              {he.library.filterLabel}
            </label>
            <select id="outcome" name="outcome" className="field" defaultValue={query.outcome}>
              {OUTCOME_FILTERS.map((filter) => (
                <option key={filter} value={filter}>
                  {he.library.filter[filter]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="sort">
              {he.library.sortLabel}
            </label>
            <select id="sort" name="sort" className="field" defaultValue={query.sort}>
              {SORT_OPTIONS.map((sort) => (
                <option key={sort} value={sort}>
                  {he.library.sort[sort]}
                </option>
              ))}
            </select>
          </div>

          <LibraryPageSizeSelect value={query.pageSize} />
        </div>

        <label
          className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-paper px-3 text-sm text-ink sm:min-h-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pb-2"
          htmlFor="favorites"
        >
          <input
            id="favorites"
            name="favorites"
            type="checkbox"
            value="1"
            defaultChecked={query.favorites}
            className="size-4 accent-accent"
          />
          <span>
            <span aria-hidden="true">★</span> {he.favorite.onlyFavorites}
          </span>
        </label>

        <div className="flex items-center gap-2">
          <button type="submit" className="btn-primary flex-1 sm:flex-none">
            {he.library.searchSubmit}
          </button>
          {hasFilters ? (
            <Link href="/" className="btn-ghost flex-1 sm:flex-none">
              {he.library.clearSearch}
            </Link>
          ) : null}
        </div>
      </form>

      {recipes.length > 0 ? (
        <RecipePicker
          key={`picker-${query.q}|${query.outcome}|${query.sort}|${query.favorites}|${query.category}|${query.pageSize}|${pageData.page}`}
          formId={SELECTION_FORM_ID}
          categories={categories}
        >
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {recipes.map((recipe) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                isOwned={recipe.ownerId === user.id}
                selectionFormId={SELECTION_FORM_ID}
              />
            ))}
          </ul>
        </RecipePicker>
      ) : (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">
            {emptyCategory
              ? he.library.categoryEmptyTitle
              : favoritesEmpty
                ? he.favorite.emptyTitle
                : isLibraryEmpty && !hasFilters
                  ? he.library.emptyTitle
                  : he.library.noResultsTitle}
          </h2>
          <p className="max-w-md text-sm text-muted">
            {emptyCategory
              ? he.library.categoryEmptyBody
              : favoritesEmpty
                ? he.favorite.emptyBody
                : isLibraryEmpty && !hasFilters
                  ? he.library.emptyBody
                  : he.library.noResultsBody}
          </p>
          {emptyCategory ? (
            <Link
              href={`/recipes/new?category=${emptyCategory.id}`}
              className="btn-primary mt-2"
            >
              {he.library.newInCategory}
            </Link>
          ) : favoritesEmpty ? (
            <Link href="/" className="btn-secondary mt-2">
              {he.library.clearSearch}
            </Link>
          ) : isLibraryEmpty && !hasFilters ? (
            <Link href="/recipes/new" className="btn-primary mt-2">
              {he.library.emptyAction}
            </Link>
          ) : (
            <Link href="/" className="btn-secondary mt-2">
              {he.library.clearSearch}
            </Link>
          )}
        </div>
      )}

      {pageData.total > 0 ? (
        <NumberedPagination
          page={pageData.page}
          pageCount={pageData.pageCount}
          total={pageData.total}
          buildHref={buildPageHref}
        />
      ) : null}
    </div>
  );
}
