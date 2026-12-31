import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { AddRecipesToCategoryDialog } from "@/components/add-recipes-to-category-dialog";
import { LibraryControls } from "@/components/library-controls";
import { LibraryEmptyIllustration } from "@/components/library-empty-illustration";
import { LibraryTabs, type LibraryTab } from "@/components/library-tabs";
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
import { parseLibraryQuery } from "@/server/recipes/schema";
import { TrashIcon } from "@/components/confirm-action-button";
import {
  countTrashedRecipes,
  listRecipeChoices,
  listRecipesPage,
  type RecipeChoiceDto,
} from "@/server/recipes/service";

export const metadata: Metadata = { title: he.library.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Shared id: the selection bar owns the form, the cards' checkboxes submit into it by attribute. */
const SELECTION_FORM_ID = "recipe-selection";

/**
 * Library header actions: compact on phones so they stay on a single line (icon-only where the
 * label is long), returning to the normal button size from `sm` up.
 */
const HEADER_ACTION_CLASS =
  "min-h-10 min-w-10 whitespace-nowrap px-2 py-1 text-xs sm:min-h-11 sm:min-w-0 sm:px-4 sm:py-2 sm:text-sm";

export default async function LibraryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const query = parseLibraryQuery(params);

  // Remember the chosen page size between visits when the URL does not carry one.
  const cookieStore = await cookies();
  if (params.pageSize === undefined) {
    const saved = Number.parseInt(
      cookieStore.get(LIBRARY_PAGE_SIZE_COOKIE)?.value ?? "",
      10,
    );
    if (isLibraryPageSize(saved)) query.pageSize = saved;
  }

  const isFolderView =
    query.category !== ALL_CATEGORIES_FILTER && query.category !== UNCATEGORIZED_FILTER;

  const [pageData, trashedCount, categories, recipeChoices] = await Promise.all([
    listRecipesPage(user.id, query),
    countTrashedRecipes(user.id),
    listCategoryOptions(user.id),
    // Folder views need the "add existing recipes" choices; fetch them alongside the page data
    // instead of after it, which used to be an extra serial database round trip.
    isFolderView ? listRecipeChoices(user.id) : Promise.resolve<RecipeChoiceDto[]>([]),
  ]);
  const recipes = pageData.items;

  const hasFilters =
    query.q !== "" ||
    query.outcome !== "all" ||
    query.favorites ||
    query.category !== ALL_CATEGORIES_FILTER;
  const activeCategory = isFolderView
    ? (categories.find((category) => category.id === query.category) ?? null)
    : null;
  // `pageData.total` counts every accessible recipe, so when there are no filters it is zero
  // exactly when the whole library is empty — no separate count query is needed.
  const isLibraryEmpty = pageData.total === 0;
  const favoritesEmpty = query.favorites && pageData.total === 0;
  // Example 1 from the design: nothing in the library yet, so hide search, tabs and filters and
  // show one New recipe button with a friendly cookbook illustration.
  const isFirstRun = isLibraryEmpty && !hasFilters && activeCategory === null;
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
    ? recipeChoices.filter(
        (recipe) =>
          recipe.categoryId === null || !activeCategorySubtree.has(recipe.categoryId),
      )
    : [];

  const libraryTabs: LibraryTab[] = [
    {
      label: he.library.tabs.all,
      href: "/",
      active: !query.favorites && !isFolderView,
    },
    {
      label: he.library.tabs.favorites,
      href: "/?favorites=1",
      active: query.favorites,
    },
    {
      label: he.library.tabs.folders,
      href: "/folders",
      active: isFolderView,
    },
  ];

  const firstRunTabs: LibraryTab[] = [
    { label: he.library.tabs.mine, href: "/", active: true },
    { label: he.library.tabs.folders, href: "/folders", active: false },
  ];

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
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {activeCategory ? (
            <p className="mb-1 flex items-center gap-1.5 text-xs text-muted">
              <Link href="/folders" className="underline underline-offset-2 hover:text-accent">
                {he.categories.title}
              </Link>
              <span aria-hidden="true">/</span>
              <span>{activeCategory.name}</span>
            </p>
          ) : null}
          <h1 className="text-2xl font-semibold text-ink sm:text-3xl">
            {activeCategory ? activeCategory.name : he.library.title}
          </h1>
          <p className="mt-1 text-sm text-muted">{he.library.count(pageData.total)}</p>
          {!isFirstRun ? (
            <p className="mt-1 text-sm leading-relaxed text-muted">{he.library.subtitle}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5 sm:gap-2">
          {trashedCount > 0 ? (
            <Link
              href="/trash"
              className={`btn-ghost ${HEADER_ACTION_CLASS}`}
              aria-label={he.trash.countLabel(trashedCount)}
              title={he.trash.countLabel(trashedCount)}
            >
              <TrashIcon className="size-4" />
              <span className="text-xs tabular-nums sm:hidden">{trashedCount}</span>
              <span className="hidden sm:inline">{he.trash.countLabel(trashedCount)}</span>
            </Link>
          ) : null}

          {activeCategory ? (
            <AddRecipesToCategoryDialog
              category={activeCategory}
              recipes={addableRecipes}
              trigger={
                <>
                  <ListPlusIcon className="size-4" />
                  <span className="hidden sm:inline">{he.categories.addExisting}</span>
                </>
              }
              triggerClassName={`btn-secondary ${HEADER_ACTION_CLASS}`}
            />
          ) : null}

          <Link
            href={activeCategory ? `/recipes/new?category=${activeCategory.id}` : "/recipes/new"}
            className={`btn-primary ${HEADER_ACTION_CLASS}`}
            aria-label={activeCategory ? he.library.newInCategory : he.nav.newRecipe}
            title={activeCategory ? he.library.newInCategory : he.nav.newRecipe}
          >
            <PlusIcon className="size-4" />
            <span className="sm:hidden">{activeCategory ? he.library.newShort : he.nav.newRecipe}</span>
            <span className="hidden sm:inline">
              {activeCategory ? he.library.newInCategory : he.nav.newRecipe}
            </span>
          </Link>
        </div>
      </header>

      {isFirstRun ? (
        <>
          <LibraryTabs tabs={firstRunTabs} />
          <div className="card flex flex-col items-center gap-4 rounded-3xl px-6 py-16 text-center sm:py-20">
            <LibraryEmptyIllustration className="h-32 w-44 text-accent/50" />
            <div className="flex flex-col gap-1.5">
              <h2 className="text-xl font-semibold text-ink">{he.library.emptyTitle}</h2>
              <p className="max-w-md text-sm text-muted">{he.library.emptyBody}</p>
            </div>
          </div>
        </>
      ) : (
        <>
          <LibraryControls
            key={`controls-${query.q}|${query.outcome}|${query.sort}|${query.favorites ? "1" : "0"}|${query.category}|${query.pageSize}`}
            q={query.q}
            outcome={query.outcome}
            sort={query.sort}
            favorites={query.favorites}
            category={query.category}
            pageSize={query.pageSize}
            categories={categories.map((category) => ({ id: category.id, label: category.label }))}
            tabs={libraryTabs}
          />

          {recipes.length > 0 ? (
            <RecipePicker
              key={`picker-${query.q}|${query.outcome}|${query.sort}|${query.favorites}|${query.category}|${query.pageSize}|${pageData.page}`}
              formId={SELECTION_FORM_ID}
              categories={categories}
            >
              <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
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
                    : he.library.noResultsTitle}
              </h2>
              <p className="max-w-md text-sm text-muted">
                {emptyCategory
                  ? he.library.categoryEmptyBody
                  : favoritesEmpty
                    ? he.favorite.emptyBody
                    : he.library.noResultsBody}
              </p>
              {emptyCategory ? (
                <Link
                  href={`/recipes/new?category=${emptyCategory.id}`}
                  className="btn-primary mt-2"
                >
                  {he.library.newInCategory}
                </Link>
              ) : (
                <Link href="/" className="btn-secondary mt-2">
                  {he.library.clearSearch}
                </Link>
              )}
            </div>
          )}
        </>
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
