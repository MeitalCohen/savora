"use client";

import Link from "next/link";
import { useState } from "react";

import { he } from "@/lib/i18n/he";

import { NewCategoryDialog, type CategoryRef } from "./category-dialog";

/**
 * Quiet action bar under the folders heading: one primary "New folder" button, a plain link back
 * to the library, and a small help link that reveals the "how to organize recipes" note.
 */
export function FoldersHeaderActions({ categories }: { categories: CategoryRef[] }) {
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <NewCategoryDialog
          categories={categories}
          label={he.categories.new}
          trigger={
            <>
              <span>{he.categories.new}</span>
              <PlusIcon className="size-4" />
            </>
          }
        />

        <span aria-hidden className="hidden h-5 w-px bg-line sm:block" />

        <Link
          href="/"
          className="text-sm font-medium text-ink underline decoration-line decoration-1 underline-offset-4 transition-colors hover:decoration-accent"
        >
          {he.recipe.backToLibrary}
        </Link>

        <span aria-hidden className="hidden h-5 w-px bg-line sm:block" />

        <button
          type="button"
          onClick={() => setHelpOpen((value) => !value)}
          aria-expanded={helpOpen}
          aria-controls="folders-help"
          className="text-sm font-medium text-ink underline decoration-line decoration-1 underline-offset-4 transition-colors hover:decoration-accent"
        >
          {he.categories.helpToggle}
        </button>
      </div>

      {helpOpen ? (
        <p
          id="folders-help"
          className="max-w-2xl rounded-xl border border-line bg-surface px-4 py-3 text-xs leading-relaxed text-muted shadow-[var(--shadow-card)]"
        >
          {he.categories.moveExistingHint}
        </p>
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
