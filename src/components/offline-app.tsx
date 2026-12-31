"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { CollapsibleSearchPanel } from "@/components/collapsible-search-panel";
import { OutcomeChip, RatingStars } from "@/components/outcome-chip";
import { RecipeSourceTag } from "@/components/recipe-source-tag";
import { ALL_CATEGORIES_FILTER, UNCATEGORIZED_FILTER } from "@/lib/categories";
import { categoryColor } from "@/lib/category-colors";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { onOfflineUpdated } from "@/lib/offline/client";
import {
  buildOfflineLibraryPath,
  countOfflineFolderRecipes,
  filterOfflineRecipes,
  normalizeOfflinePath,
  parseOfflineView,
  type OfflineLibraryQuery,
} from "@/lib/offline/query";
import { readOfflineSnapshot } from "@/lib/offline/store";
import type { OfflineRecipe, OfflineSnapshot } from "@/lib/offline/types";
import { formatIngredientAmount } from "@/lib/quantity";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; snapshot: OfflineSnapshot }
  | { status: "empty" };

type Navigate = (path: string) => void;

/**
 * Standalone offline reader. Served from the service worker cache when the network is down, it
 * reads the IndexedDB snapshot and renders read-only library, folder and recipe views.
 *
 * Navigation inside the reader uses plain anchors + history.pushState, so it never depends on
 * Next.js RSC fetches. While online, internal links are left to the real app.
 */
function initialTargetPath(): string {
  if (typeof window === "undefined") return "/";
  const url = new URL(window.location.href);
  return url.pathname === "/offline"
    ? normalizeOfflinePath(url.searchParams.get("path"))
    : normalizeOfflinePath(`${url.pathname}${url.search}`);
}

function initialOnlineState(): boolean {
  return typeof navigator === "undefined" ? false : navigator.onLine;
}

export function OfflineApp() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [target, setTarget] = useState<string>(initialTargetPath);
  const [online, setOnline] = useState<boolean>(initialOnlineState);
  const [connectionRestored, setConnectionRestored] = useState(false);

  const load = useCallback(async () => {
    const snapshot = await readOfflineSnapshot();
    setState(snapshot ? { status: "ready", snapshot } : { status: "empty" });
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const initial = url.pathname === "/offline" ? url.searchParams.get("path") : null;

    // Replace the wrapper URL with the real app path when offline (or when it came from the
    // service worker redirect), so refreshing and the back button keep working naturally.
    if (url.pathname === "/offline" && (!navigator.onLine || initial !== null)) {
      window.history.replaceState(null, "", normalizeOfflinePath(initial));
    }

    let active = true;
    void readOfflineSnapshot().then((snapshot) => {
      if (!active) return;
      setState(snapshot ? { status: "ready", snapshot } : { status: "empty" });
    });

    const stopListening = onOfflineUpdated(() => {
      void load();
    });
    const handleOnline = () => {
      setOnline(true);
      setConnectionRestored(true);
    };
    const handleOffline = () => setOnline(false);
    const handlePopState = (event: PopStateEvent) => {
      // The router's own popstate handler would try an RSC navigation, which cannot work
      // offline. Capture the event before it does and render from the local snapshot instead.
      event.stopImmediatePropagation();
      setTarget(normalizeOfflinePath(`${window.location.pathname}${window.location.search}`));
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("popstate", handlePopState, true);
    return () => {
      active = false;
      stopListening();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("popstate", handlePopState, true);
    };
  }, [load]);

  const view = useMemo(() => parseOfflineView(target), [target]);

  const navigate = useCallback<Navigate>((path) => {
    const next = normalizeOfflinePath(path);
    window.history.pushState(null, "", next);
    setTarget(next);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (state.status !== "ready") {
      document.title = `${he.offline.pageTitle} · ${he.app.name}`;
      return;
    }

    if (view.kind === "recipe") {
      const recipe = state.snapshot.recipes.find((item) => item.id === view.id);
      document.title = `${recipe ? recipe.title : he.offline.notFoundTitle} · ${he.app.name}`;
    } else if (view.kind === "folders") {
      document.title = `${he.offline.foldersTitle} · ${he.app.name}`;
    } else {
      document.title = `${he.offline.libraryTitle} · ${he.app.name}`;
    }
  }, [state, view]);

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 py-2">
          <OfflineLink
            href="/"
            navigate={navigate}
            className="flex min-w-0 items-center gap-2 rounded-xl py-1 text-base font-bold text-ink"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- cached static icon, no optimizer offline */}
            <img
              src="/savora-icon.png"
              alt=""
              width={32}
              height={32}
              aria-hidden="true"
              className="size-8 shrink-0 rounded-xl"
            />
            <span className="truncate">{he.app.name}</span>
          </OfflineLink>
          <span className="chip ms-auto shrink-0 bg-paper text-muted">{he.offline.badge}</span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-12 pt-6">
        {connectionRestored ? (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success"
          >
            <span className="font-medium">{he.offline.backOnline}</span>
            <a href={target} className="btn-primary">
              {he.offline.backOnlineAction}
            </a>
          </div>
        ) : null}

        {state.status === "loading" ? (
          <p className="text-sm text-muted">{he.offline.loading}</p>
        ) : null}

        {state.status === "empty" ? <OfflineEmpty online={online} onRetry={load} /> : null}

        {state.status === "ready" ? (
          view.kind === "recipe" ? (
            <OfflineRecipeDetail
              snapshot={state.snapshot}
              recipeId={view.id}
              navigate={navigate}
            />
          ) : view.kind === "folders" ? (
            <OfflineFolders snapshot={state.snapshot} navigate={navigate} />
          ) : (
            <OfflineLibrary
              key={`${view.query.q}|${view.query.category}|${view.query.favorites ? "1" : "0"}`}
              snapshot={state.snapshot}
              query={view.query}
              navigate={navigate}
            />
          )
        ) : null}

        {state.status === "ready" ? (
          <p className="mt-6 text-xs text-muted">
            {he.offline.savedAt(formatDate(state.snapshot.generatedAt))}
          </p>
        ) : null}
      </main>
    </div>
  );
}

function OfflineEmpty({ online, onRetry }: { online: boolean; onRetry: () => void }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
      <h1 className="text-lg font-semibold text-ink">{he.offline.emptyTitle}</h1>
      <p className="max-w-md text-sm text-muted">{he.offline.emptyBody}</p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        {online ? (
          <a href="/settings/profile" className="btn-primary">
            {he.offline.emptyAction}
          </a>
        ) : null}
        <button type="button" className="btn-secondary" onClick={onRetry}>
          {he.offline.retry}
        </button>
      </div>
    </div>
  );
}

function OfflineLibrary({
  snapshot,
  query,
  navigate,
}: {
  snapshot: OfflineSnapshot;
  query: OfflineLibraryQuery;
  navigate: Navigate;
}) {
  // Remounted by the parent with a key whenever the URL query changes, so the draft starts
  // from the current filters without an effect synchronizing state.
  const [draft, setDraft] = useState(query);

  const recipes = useMemo(
    () =>
      filterOfflineRecipes(snapshot, {
        q: query.q,
        category: query.category,
        favorites: query.favorites,
      }),
    [snapshot, query.q, query.category, query.favorites],
  );

  const hasFilters =
    query.q.trim() !== "" ||
    query.category !== ALL_CATEGORIES_FILTER ||
    query.favorites;
  const libraryEmpty = snapshot.recipes.length === 0 && !hasFilters;

  const apply = (next: OfflineLibraryQuery) => {
    setDraft(next);
    navigate(buildOfflineLibraryPath(next));
  };

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.offline.libraryTitle}</h1>
          <p className="mt-1 text-sm text-muted">{he.library.count(recipes.length)}</p>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
            {he.library.intro}
          </p>
        </div>
        <OfflineLink href="/folders" navigate={navigate} className="btn-secondary">
          {he.offline.foldersTitle}
        </OfflineLink>
      </header>

      <CollapsibleSearchPanel
        id="offline-library"
        title={he.offline.searchPanelTitle}
        active={hasFilters}
        showTitle={false}
      >
        <form
          className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:flex-wrap sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            apply({ ...draft, q: draft.q.trim() });
          }}
        >
          <div className="min-w-0 flex-1 sm:min-w-48">
            <label className="label" htmlFor="offline-q">
              {he.offline.searchLabel}
            </label>
            <input
              id="offline-q"
              name="q"
              type="search"
              className="field"
              value={draft.q}
              onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              placeholder={he.offline.searchPlaceholder}
              maxLength={200}
            />
          </div>

          <div>
            <label className="label" htmlFor="offline-category">
              {he.offline.categoryLabel}
            </label>
            <select
              id="offline-category"
              name="category"
              className="field"
              value={draft.category}
              onChange={(event) => {
                const next = { ...draft, category: event.target.value };
                apply(next);
              }}
            >
              <option value={ALL_CATEGORIES_FILTER}>{he.offline.allCategories}</option>
              <option value={UNCATEGORIZED_FILTER}>{he.offline.uncategorized}</option>
              {snapshot.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </div>

          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-paper px-3 text-sm text-ink sm:min-h-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pb-2">
            <input
              type="checkbox"
              name="favorites"
              value="1"
              checked={draft.favorites}
              onChange={(event) => {
                const next = { ...draft, favorites: event.target.checked };
                apply(next);
              }}
              className="size-4 accent-accent"
            />
            <span>
              <span aria-hidden="true">★</span> {he.offline.onlyFavorites}
            </span>
          </label>

          <div className="flex items-center gap-2">
            <button type="submit" className="btn-primary flex-1 sm:flex-none">
              {he.offline.searchSubmit}
            </button>
            {hasFilters ? (
              <button
                type="button"
                className="btn-ghost flex-1 sm:flex-none"
                onClick={() =>
                  apply({ q: "", category: ALL_CATEGORIES_FILTER, favorites: false })
                }
              >
                {he.offline.clearSearch}
              </button>
            ) : null}
          </div>
        </form>
      </CollapsibleSearchPanel>

      {recipes.length > 0 ? (
        <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {recipes.map((recipe) => (
            <OfflineRecipeCard key={recipe.id} recipe={recipe} navigate={navigate} />
          ))}
        </ul>
      ) : (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">
            {libraryEmpty ? he.library.emptyTitle : he.offline.noResultsTitle}
          </h2>
          <p className="max-w-md text-sm text-muted">
            {libraryEmpty ? he.library.emptyBody : he.offline.noResultsBody}
          </p>
          {!libraryEmpty && hasFilters ? (
            <button
              type="button"
              className="btn-secondary mt-2"
              onClick={() =>
                apply({ q: "", category: ALL_CATEGORIES_FILTER, favorites: false })
              }
            >
              {he.offline.clearSearch}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function OfflineRecipeCard({
  recipe,
  navigate,
}: {
  recipe: OfflineRecipe;
  navigate: Navigate;
}) {
  const time = recipe.totalTimeMinutes ?? recipe.prepTimeMinutes ?? recipe.cookTimeMinutes;
  const folderColor = recipe.category ? categoryColor(recipe.category.id) : null;
  const recipeHref = `/recipes/${recipe.id}`;

  return (
    <li className="card flex flex-col gap-2 rounded-xl p-3">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-start gap-x-1.5 gap-y-1">
          <OfflineLink href={recipeHref} navigate={navigate} className="min-w-0 flex-1">
            <h2 className="line-clamp-2 text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink underline underline-offset-2 hover:text-accent">
              {recipe.title}
            </h2>
          </OfflineLink>
          <RecipeSourceTag recipe={recipe} className="px-2 py-0.5 text-[10px]" />
        </div>

        {recipe.category || recipe.status !== "READY" ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {recipe.category ? (
              <OfflineLink
                href={buildOfflineLibraryPath({
                  q: "",
                  category: recipe.category.id,
                  favorites: false,
                })}
                navigate={navigate}
                className="inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold leading-none underline underline-offset-2 transition-colors hover:brightness-95"
                style={
                  folderColor
                    ? {
                        color: folderColor.color,
                        backgroundColor: folderColor.soft,
                        borderColor: folderColor.border,
                      }
                    : undefined
                }
                title={`${he.recipe.categoryLabel}: ${recipe.category.name}`}
              >
                <span className="max-w-40 truncate">{recipe.category.name}</span>
              </OfflineLink>
            ) : null}
            {recipe.status !== "READY" ? (
              <span className="chip w-fit bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
                {he.status[recipe.status]}
              </span>
            ) : null}
          </div>
        ) : null}

        {recipe.description ? (
          <OfflineLink href={recipeHref} navigate={navigate} className="block">
            <p className="line-clamp-2 text-xs leading-snug text-muted underline underline-offset-2">
              {recipe.description}
            </p>
          </OfflineLink>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted">
        <OutcomeChip outcome={recipe.latestOutcome} className="px-2 py-0.5 text-[10px]" />
        {recipe.attemptCount > 1 ? (
          <span>{he.card.cookedTimes(recipe.attemptCount)}</span>
        ) : null}
        <span aria-hidden="true">·</span>
        <span>{he.card.ingredientsCount(recipe.ingredientCount)}</span>
        {time !== null ? (
          <>
            <span aria-hidden="true">·</span>
            <span>
              {time} {he.recipe.meta.minutes}
            </span>
          </>
        ) : null}
        {recipe.difficulty ? (
          <>
            <span aria-hidden="true">·</span>
            <span>{he.difficulty[recipe.difficulty]}</span>
          </>
        ) : null}
      </div>
    </li>
  );
}

function OfflineFolders({
  snapshot,
  navigate,
}: {
  snapshot: OfflineSnapshot;
  navigate: Navigate;
}) {
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">{he.offline.foldersTitle}</h1>
        <OfflineLink href="/" navigate={navigate} className="btn-secondary">
          {he.offline.backToLibrary}
        </OfflineLink>
      </header>

      {snapshot.categories.length > 0 ? (
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {snapshot.categories.map((category) => (
            <li key={category.id}>
              <OfflineLink
                href={buildOfflineLibraryPath({
                  q: "",
                  category: category.id,
                  favorites: false,
                })}
                navigate={navigate}
                className="card flex items-center justify-between gap-3 p-4 transition-colors hover:border-accent/40"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink">
                    {category.label}
                  </span>
                  {category.isShared ? (
                    <span className="mt-0.5 block truncate text-xs text-muted">
                      {category.sharedBy
                        ? he.offline.sharedBy(category.sharedBy)
                        : he.categories.sharedBadge}
                    </span>
                  ) : null}
                </span>
                <span className="chip shrink-0 bg-paper text-muted">
                  {he.offline.folderCount(countOfflineFolderRecipes(snapshot, category.id))}
                </span>
              </OfflineLink>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">{he.offline.foldersEmptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{he.offline.foldersEmptyBody}</p>
        </div>
      )}
    </div>
  );
}

function OfflineRecipeDetail({
  snapshot,
  recipeId,
  navigate,
}: {
  snapshot: OfflineSnapshot;
  recipeId: string;
  navigate: Navigate;
}) {
  const recipe = snapshot.recipes.find((item) => item.id === recipeId) ?? null;

  if (!recipe) {
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
        <h1 className="text-lg font-semibold text-ink">{he.offline.notFoundTitle}</h1>
        <p className="max-w-md text-sm text-muted">{he.offline.notFoundBody}</p>
        <OfflineLink href="/" navigate={navigate} className="btn-secondary mt-2">
          {he.offline.backToLibrary}
        </OfflineLink>
      </div>
    );
  }

  const isOwner = recipe.ownerId === snapshot.user.id;
  const folderColor = recipe.category ? categoryColor(recipe.category.id) : null;

  const meta: Array<{ label: string; value: string }> = [];
  if (recipe.prepTimeMinutes !== null) {
    meta.push({
      label: he.recipe.meta.prep,
      value: `${recipe.prepTimeMinutes} ${he.recipe.meta.minutes}`,
    });
  }
  if (recipe.cookTimeMinutes !== null) {
    meta.push({
      label: he.recipe.meta.cook,
      value: `${recipe.cookTimeMinutes} ${he.recipe.meta.minutes}`,
    });
  }
  if (recipe.totalTimeMinutes !== null) {
    meta.push({
      label: he.recipe.meta.total,
      value: `${recipe.totalTimeMinutes} ${he.recipe.meta.minutes}`,
    });
  }
  if (recipe.servings !== null || recipe.servingsText !== null) {
    meta.push({
      label: he.recipe.meta.servings,
      value: recipe.servingsText ?? recipe.servings ?? "",
    });
  }
  if (recipe.difficulty !== null) {
    meta.push({ label: he.recipe.meta.difficulty, value: he.difficulty[recipe.difficulty] });
  }

  return (
    <article className="flex flex-col gap-5">
      <div>
        <OfflineLink
          href="/"
          navigate={navigate}
          className="text-sm text-muted underline underline-offset-2 hover:text-accent"
        >
          {he.offline.backToLibrary}
        </OfflineLink>
      </div>

      <div
        role="status"
        className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent"
      >
        {he.offline.readOnlyNotice}
      </div>

      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-ink sm:text-3xl">{recipe.title}</h1>
          <RecipeSourceTag recipe={recipe} />
          {recipe.category ? (
            <span
              className="chip border"
              style={
                folderColor
                  ? {
                      color: folderColor.color,
                      backgroundColor: folderColor.soft,
                      borderColor: folderColor.border,
                    }
                  : undefined
              }
              title={`${he.recipe.categoryLabel}: ${recipe.category.name}`}
            >
              {recipe.category.name}
            </span>
          ) : null}
          {recipe.status !== "READY" ? (
            <span className="chip bg-accent-soft text-accent">{he.status[recipe.status]}</span>
          ) : null}
        </div>
        {recipe.description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-muted">{recipe.description}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <OutcomeChip outcome={recipe.latestOutcome} />
          <span>{he.recipe.attemptedTimes(recipe.attemptCount)}</span>
          {recipe.latestCookedAt ? (
            <span>
              · {he.card.lastCooked} {formatDate(recipe.latestCookedAt)}
            </span>
          ) : null}
        </div>
      </header>

      {!isOwner ? (
        <div
          role="status"
          className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent"
        >
          <p className="font-medium">
            {he.recipe.sharedBadge} · {recipe.ownerName}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed">{he.offline.sharedReadOnly}</p>
        </div>
      ) : null}

      {meta.length > 0 ? (
        <dl className="card grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
          {meta.map((entry) => (
            <div key={entry.label}>
              <dt className="text-xs text-muted">{entry.label}</dt>
              <dd className="mt-0.5 text-sm font-medium text-ink">{entry.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.recipe.ingredients}</h2>
          {recipe.ingredients.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line">
              {recipe.ingredients.map((ingredient) => {
                const amount = formatIngredientAmount(
                  ingredient.quantity,
                  ingredient.originalQuantityText,
                  ingredient.unit,
                );
                return (
                  <li
                    key={ingredient.id}
                    className="flex flex-wrap items-baseline gap-1.5 py-2 text-sm"
                  >
                    {amount ? <span className="font-medium text-ink">{amount}</span> : null}
                    <span className="text-ink">{ingredient.name}</span>
                    {ingredient.isOptional ? (
                      <span className="chip bg-paper text-muted">{he.common.optional}</span>
                    ) : null}
                    {ingredient.notes ? (
                      <span className="text-xs text-muted">({ingredient.notes})</span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">{he.recipe.noIngredients}</p>
          )}
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.recipe.steps}</h2>
          {recipe.steps.length > 0 ? (
            <ol className="flex flex-col gap-3">
              {recipe.steps.map((step) => (
                <li key={step.id} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent"
                  >
                    {step.position + 1}
                  </span>
                  <div className="flex flex-col gap-1">
                    <p className="text-sm leading-relaxed text-ink">{step.text}</p>
                    {step.durationMinutes !== null || step.temperatureValue !== null ? (
                      <p className="text-xs text-muted">
                        {[
                          step.durationMinutes !== null
                            ? `${step.durationMinutes} ${he.recipe.meta.minutes}`
                            : null,
                          step.temperatureValue !== null
                            ? `${step.temperatureValue}${step.temperatureUnit ? ` ${step.temperatureUnit}` : ""}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                    {step.notes ? <p className="text-xs text-muted">{step.notes}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">{he.recipe.noSteps}</p>
          )}
        </section>
      </div>

      {recipe.notes ? (
        <section className="card flex flex-col gap-2 p-5">
          <h2 className="section-title">{he.recipe.notes}</h2>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{recipe.notes}</p>
        </section>
      ) : null}

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.recipe.sources}</h2>
        {recipe.sources.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {recipe.sources.map((source) => (
              <li key={source.id} className="flex flex-wrap items-center gap-2 text-sm">
                {source.sourceUrl ? (
                  <span
                    dir="ltr"
                    className="max-w-full truncate text-accent"
                    title={source.sourceUrl}
                  >
                    {source.sourceUrl}
                  </span>
                ) : null}
                <span className="chip bg-paper text-muted">{he.sourceType[source.sourceType]}</span>
                <span className="chip bg-paper text-muted">{source.platform}</span>
                {source.accessStatus !== "SUCCESS" ? (
                  <span className="chip bg-warning-soft text-warning">
                    {he.accessStatus[source.accessStatus]}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{he.sourceType.MANUAL}</p>
        )}
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.recipe.cookingHistory}</h2>
        {recipe.attempts.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {recipe.attempts.map((attempt) => (
              <li key={attempt.id} className="rounded-xl border border-line bg-paper/50 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <OutcomeChip outcome={attempt.outcome} />
                  <span className="text-muted">{formatDate(attempt.cookedAt)}</span>
                  <RatingStars rating={attempt.rating} />
                </div>
                {attempt.changesMade ? (
                  <p className="mt-2 text-sm text-ink">
                    <span className="text-xs font-medium text-muted">{he.cooked.changes}: </span>
                    {attempt.changesMade}
                  </p>
                ) : null}
                {attempt.notes ? (
                  <p className="mt-1 text-sm text-ink">
                    <span className="text-xs font-medium text-muted">{he.cooked.notes}: </span>
                    {attempt.notes}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{he.recipe.noAttempts}</p>
        )}
      </section>
    </article>
  );
}

function OfflineLink({
  href,
  navigate,
  className,
  style,
  title,
  children,
}: {
  href: string;
  navigate: Navigate;
  className?: string;
  style?: CSSProperties;
  title?: string;
  children: ReactNode;
}) {
  const handleClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    if (event.currentTarget.target && event.currentTarget.target !== "_self") return;

    // While online, internal links go to the real app as normal full navigations. Offline,
    // keep everything inside the cached reader without touching the network.
    if (typeof navigator !== "undefined" && navigator.onLine) return;

    event.preventDefault();
    navigate(href);
  };

  return (
    <a href={href} className={className} style={style} title={title} onClick={handleClick}>
      {children}
    </a>
  );
}
