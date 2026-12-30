"use client";

import { useActionState, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { he } from "@/lib/i18n/he";
import {
  moveSelectedRecipesToCategoryAction,
  type MoveRecipesFormState,
} from "@/server/categories/actions";

export type AddableRecipeOption = {
  id: string;
  title: string;
  categoryId: string | null;
};

/**
 * Popup opened from a folder: lets the user search the library and tick existing recipes to file
 * them into this folder. Reuses the same owner-scoped bulk action as the library selection bar.
 */
export function AddRecipesToCategoryDialog({
  category,
  recipes,
  trigger,
  triggerClassName = "btn-secondary",
}: {
  category: { id: string; name: string };
  /** Owner recipes that are not already in this folder. */
  recipes: AddableRecipeOption[];
  /** Custom trigger content (e.g. an icon); the label still supplies the accessible name. */
  trigger?: ReactNode;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = `${he.categories.addExisting}: ${category.name}`;

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
      >
        {trigger ?? he.categories.addExisting}
      </button>

      {open ? (
        <AddRecipesDialog
          category={category}
          recipes={recipes}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

export function AddRecipesDialog({
  category,
  recipes,
  onClose,
}: {
  category: { id: string; name: string };
  recipes: AddableRecipeOption[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<MoveRecipesFormState, FormData>(
    moveSelectedRecipesToCategoryAction,
    null,
  );
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (state?.status === "moved") onClose();
  }, [state, onClose]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (needle === "") return recipes;
    return recipes.filter((recipe) => recipe.title.toLowerCase().includes(needle));
  }, [recipes, search]);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectVisible = () => {
    setSelected((current) => {
      const next = new Set(current);
      visible.forEach((recipe) => next.add(recipe.id));
      return next;
    });
  };

  const titleId = "add-recipes-dialog-title";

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
      <form action={formAction} className="flex flex-col gap-3 p-5">
        <h2 id={titleId} className="text-lg font-semibold text-ink">
          {he.categories.addExistingTitle(category.name)}
        </h2>
        <p className="hint">{he.categories.addExistingHint}</p>

        <input type="hidden" name="categoryId" value={category.id} />
        {[...selected].map((id) => (
          <input key={id} type="hidden" name="recipeIds" value={id} />
        ))}

        {recipes.length === 0 ? (
          <p className="rounded-xl border border-line bg-paper px-3 py-6 text-center text-sm text-muted">
            {he.categories.addExistingEmpty}
          </p>
        ) : (
          <>
            <input
              type="search"
              className="field"
              placeholder={he.categories.addExistingSearchPlaceholder}
              aria-label={he.categories.addExistingSearchPlaceholder}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              maxLength={200}
              autoFocus
            />

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                className="btn-ghost min-h-9 px-2 py-1 text-xs"
                onClick={selectVisible}
                disabled={visible.length === 0}
              >
                {he.categories.addExistingSelectAll}
              </button>
              <button
                type="button"
                className="btn-ghost min-h-9 px-2 py-1 text-xs"
                onClick={() => setSelected(new Set())}
                disabled={selected.size === 0}
              >
                {he.categories.addExistingClear}
              </button>
              <span className="ms-auto text-muted">
                {he.shoppingList.selectedCount(selected.size)}
              </span>
            </div>

            {visible.length === 0 ? (
              <p className="rounded-xl border border-line bg-paper px-3 py-4 text-center text-sm text-muted">
                {he.categories.addExistingNoResults}
              </p>
            ) : (
              <ul className="flex max-h-64 flex-col divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {visible.map((recipe) => (
                  <li key={recipe.id}>
                    <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-ink hover:bg-paper">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-accent"
                        checked={selected.has(recipe.id)}
                        onChange={() => toggle(recipe.id)}
                      />
                      <span className="min-w-0 flex-1 truncate">{recipe.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {state?.status === "error" ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {state.message}
          </p>
        ) : null}

        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {he.categories.cancel}
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={pending || selected.size === 0}
          >
            {pending ? he.categories.moving : he.categories.addExistingSubmit}
          </button>
        </div>
      </form>
    </dialog>
  );
}
