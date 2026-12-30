"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { he } from "@/lib/i18n/he";

import {
  AddRecipesDialog,
  type AddableRecipeOption,
} from "./add-recipes-to-category-dialog";

/**
 * Single "+" trigger on a folder card. The popup offers both ways to add a recipe to the folder:
 * writing/importing a brand-new one, or picking existing recipes from the library.
 */
export function CategoryAddDialog({
  category,
  recipes,
  trigger,
  triggerClassName = "btn-secondary",
}: {
  category: { id: string; name: string };
  /** Owner recipes that are not already in this folder. */
  recipes: AddableRecipeOption[];
  /** Custom trigger content (for example an icon + label); the label still names the button. */
  trigger?: ReactNode;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = `${he.categories.addToFolder}: ${category.name}`;

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
      >
        {trigger ?? <PlusIcon className="size-4" />}
      </button>

      {open ? (
        <CategoryAddFlow
          category={category}
          recipes={recipes}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/**
 * Controlled add-recipes flow for a folder: first the "new or existing recipe" choice, then the
 * existing-recipes picker. Rendered by the folder row menu and by the shared-folder action.
 */
export function CategoryAddFlow({
  category,
  recipes,
  onClose,
}: {
  category: { id: string; name: string };
  /** Owner recipes that are not already in this folder. */
  recipes: AddableRecipeOption[];
  onClose: () => void;
}) {
  const [choosingExisting, setChoosingExisting] = useState(false);

  return choosingExisting ? (
    <AddRecipesDialog category={category} recipes={recipes} onClose={onClose} />
  ) : (
    <CategoryAddMenuDialog
      category={category}
      onChooseExisting={() => setChoosingExisting(true)}
      onClose={onClose}
    />
  );
}

function CategoryAddMenuDialog({
  category,
  onChooseExisting,
  onClose,
}: {
  category: { id: string; name: string };
  onChooseExisting: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = "category-add-dialog-title";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-3 p-5">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {he.categories.addToFolderTitle(category.name)}
          </h2>
          <p className="hint">{he.categories.addToFolderHint}</p>
        </div>

        <Link
          href={`/recipes/new?category=${category.id}`}
          onClick={onClose}
          className="flex items-center gap-3 rounded-xl border border-line bg-paper/50 px-3 py-3 text-start text-sm text-ink transition-colors hover:border-accent hover:bg-paper"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <PlusIcon className="size-4" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{he.categories.addNewOption}</span>
            <span className="text-xs text-muted">{he.categories.addNewOptionHint}</span>
          </span>
        </Link>

        <button
          type="button"
          onClick={onChooseExisting}
          className="flex items-center gap-3 rounded-xl border border-line bg-paper/50 px-3 py-3 text-start text-sm text-ink transition-colors hover:border-accent hover:bg-paper"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <ListPlusIcon className="size-4" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{he.categories.addExisting}</span>
            <span className="text-xs text-muted">{he.categories.addExistingOptionHint}</span>
          </span>
        </button>
      </div>

      <div className="flex justify-end border-t border-line px-5 py-3">
        <button type="button" className="btn-secondary" onClick={onClose}>
          {he.categories.cancel}
        </button>
      </div>
    </dialog>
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
