import type { Metadata } from "next";
import Link from "next/link";

import { RecipeCard } from "@/components/recipe-card";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import {
  OUTCOME_FILTERS,
  SORT_OPTIONS,
  parseLibraryQuery,
} from "@/server/recipes/schema";
import { TrashIcon } from "@/components/confirm-action-button";
import { countRecipes, countTrashedRecipes, listRecipes } from "@/server/recipes/service";

export const metadata: Metadata = { title: he.library.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LibraryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const query = parseLibraryQuery(await searchParams);

  const [recipes, totalRecipes, trashedCount] = await Promise.all([
    listRecipes(user.id, query),
    countRecipes(user.id),
    countTrashedRecipes(user.id),
  ]);

  const hasFilters = query.q !== "" || query.outcome !== "all" || query.favorites;
  const isLibraryEmpty = totalRecipes === 0;
  const favoritesEmpty = query.favorites && recipes.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.library.title}</h1>
          <p className="mt-1 text-sm text-muted">{he.library.count(recipes.length)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {trashedCount > 0 ? (
            <Link href="/trash" className="btn-ghost">
              <TrashIcon className="size-4" />
              {he.trash.countLabel(trashedCount)}
            </Link>
          ) : null}
          <Link href="/recipes/new" className="btn-primary">
            {he.nav.newRecipe}
          </Link>
        </div>
      </header>

      {/* Keyed by the active query: these inputs are uncontrolled, so without a remount a
          client-side navigation (e.g. the ★ nav shortcut) would keep stale values visible
          while the list below is already filtered. */}
      <form
        key={`${query.q}|${query.outcome}|${query.sort}|${query.favorites}`}
        method="get"
        className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-end"
      >
        <div className="min-w-0 flex-1">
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

        <label className="flex items-center gap-2 pb-2 text-sm text-ink" htmlFor="favorites">
          <input
            id="favorites"
            name="favorites"
            type="checkbox"
            value="1"
            defaultChecked={query.favorites}
            className="size-4 accent-[--color-accent]"
          />
          <span>
            <span aria-hidden="true">★</span> {he.favorite.onlyFavorites}
          </span>
        </label>

        <div className="flex items-center gap-2">
          <button type="submit" className="btn-primary">
            {he.library.searchSubmit}
          </button>
          {hasFilters ? (
            <Link href="/" className="btn-ghost">
              {he.library.clearSearch}
            </Link>
          ) : null}
        </div>
      </form>

      {recipes.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {recipes.map((recipe) => (
            <RecipeCard key={recipe.id} recipe={recipe} />
          ))}
        </ul>
      ) : (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">
            {favoritesEmpty
              ? he.favorite.emptyTitle
              : isLibraryEmpty && !hasFilters
                ? he.library.emptyTitle
                : he.library.noResultsTitle}
          </h2>
          <p className="max-w-md text-sm text-muted">
            {favoritesEmpty
              ? he.favorite.emptyBody
              : isLibraryEmpty && !hasFilters
                ? he.library.emptyBody
                : he.library.noResultsBody}
          </p>
          {favoritesEmpty ? (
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
    </div>
  );
}
