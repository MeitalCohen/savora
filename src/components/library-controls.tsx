"use client";

import Link from "next/link";
import { useId, useRef } from "react";

import { LibraryPageSizeSelect } from "@/components/library-page-size-select";
import { LibraryTabs, type LibraryTab } from "@/components/library-tabs";
import { ALL_CATEGORIES_FILTER, UNCATEGORIZED_FILTER } from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import { LIBRARY_DEFAULT_PAGE_SIZE } from "@/lib/library-pagination";
import { OUTCOME_FILTERS, SORT_OPTIONS } from "@/server/recipes/schema";

export type LibraryFilterCategory = { id: string; label: string };

/**
 * Compact library controls from the "personal cookbook" layout: one search box, one Filters
 * button, All / Favorites / Folders tabs, and a quiet sort dropdown under them.
 *
 * Advanced filters are always collapsed. The Filters button opens them as a modal `<dialog>`;
 * the fields stay mounted inside the dialog (even while it is closed), so a search or sort
 * change still submits the active category / outcome / page size instead of silently dropping
 * them.
 */
export function LibraryControls({
  q,
  outcome,
  sort,
  favorites,
  category,
  pageSize,
  categories,
  tabs,
}: {
  q: string;
  outcome: string;
  sort: string;
  favorites: boolean;
  category: string;
  pageSize: number;
  categories: LibraryFilterCategory[];
  tabs: LibraryTab[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const advancedCount =
    (outcome !== "all" ? 1 : 0) +
    (category !== ALL_CATEGORIES_FILTER ? 1 : 0) +
    (pageSize !== LIBRARY_DEFAULT_PAGE_SIZE ? 1 : 0);
  const hasFilters = q !== "" || outcome !== "all" || favorites || category !== ALL_CATEGORIES_FILTER;

  const openFilters = () => {
    if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
  };
  const closeFilters = () => dialogRef.current?.close();

  return (
    <form method="get" className="flex flex-col gap-4">
      {favorites ? <input type="hidden" name="favorites" value="1" /> : null}

      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <label className="sr-only" htmlFor="q">
            {he.library.searchLabel}
          </label>
          <input
            id="q"
            name="q"
            type="search"
            className="field ps-11 pe-3"
            defaultValue={q}
            placeholder={he.library.searchPlaceholder}
            maxLength={200}
          />
          <button
            type="submit"
            aria-label={he.library.searchSubmit}
            title={he.library.searchSubmit}
            className="absolute start-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted transition-colors hover:bg-paper hover:text-accent"
          >
            <SearchIcon className="size-5" />
          </button>
        </div>

        <button
          type="button"
          aria-haspopup="dialog"
          aria-controls={titleId}
          onClick={openFilters}
          className="btn-secondary min-h-11 shrink-0 gap-2 px-3"
        >
          <SlidersIcon className="size-4" />
          <span>{he.library.filtersButton}</span>
          {advancedCount > 0 ? (
            <span className="grid size-5 place-items-center rounded-full bg-accent text-[10px] font-semibold text-on-accent">
              {advancedCount}
            </span>
          ) : null}
        </button>
      </div>

      <LibraryTabs tabs={tabs} />

      <div className="flex items-center justify-start">
        <label className="sr-only" htmlFor="sort">
          {he.library.sortLabel}
        </label>
        <div className="relative inline-flex items-center">
          <select
            id="sort"
            name="sort"
            defaultValue={sort}
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            className="min-h-9 appearance-none bg-transparent pe-6 text-sm font-medium text-muted transition-colors hover:text-ink focus:text-ink"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {he.library.sort[option]}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute end-0 size-4 text-muted" />
        </div>
      </div>

      <dialog
        ref={dialogRef}
        id={titleId}
        aria-labelledby={`${titleId}-title`}
        onCancel={(event) => {
          event.preventDefault();
          closeFilters();
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) closeFilters();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40"
      >
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id={`${titleId}-title`} className="text-lg font-semibold text-ink">
              {he.library.filtersPanelTitle}
            </h2>
            <button
              type="button"
              onClick={closeFilters}
              aria-label={he.common.cancel}
              title={he.common.cancel}
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-paper hover:text-ink"
            >
              <CloseIcon className="size-5" />
            </button>
          </div>

          <div className="flex flex-col gap-3">
            <div>
              <label className="label" htmlFor="category">
                {he.library.categoryLabel}
              </label>
              <select id="category" name="category" className="field" defaultValue={category}>
                <option value={ALL_CATEGORIES_FILTER}>{he.library.allCategories}</option>
                <option value={UNCATEGORIZED_FILTER}>{he.library.uncategorized}</option>
                {categories.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label" htmlFor="outcome">
                {he.library.filterLabel}
              </label>
              <select id="outcome" name="outcome" className="field" defaultValue={outcome}>
                {OUTCOME_FILTERS.map((filter) => (
                  <option key={filter} value={filter}>
                    {he.library.filter[filter]}
                  </option>
                ))}
              </select>
            </div>

            <LibraryPageSizeSelect value={pageSize} />
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            {hasFilters ? (
              <Link href="/" className="btn-ghost min-h-10 px-3 py-1 text-sm">
                {he.library.clearSearch}
              </Link>
            ) : null}
            <button type="button" className="btn-secondary min-h-10" onClick={closeFilters}>
              {he.common.cancel}
            </button>
            <button type="submit" className="btn-primary min-h-10">
              {he.library.applyFilters}
            </button>
          </div>
        </div>
      </dialog>
    </form>
  );
}

function SearchIcon({ className }: { className?: string }) {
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
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 4.5 4.5" />
    </svg>
  );
}

function SlidersIcon({ className }: { className?: string }) {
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
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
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
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function CloseIcon({ className }: { className?: string }) {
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
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
