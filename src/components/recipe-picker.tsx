"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";

import { NEW_CATEGORY_VALUE } from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import {
  moveSelectedRecipesToCategoryAction,
  type MoveRecipesFormState,
} from "@/server/categories/actions";

export type PickerCategoryOption = {
  id: string;
  name: string;
  parentId?: string | null;
  label?: string;
  isShared?: boolean;
  sharedBy?: string | null;
};

/**
 * Multi-select wrapper for the library.
 *
 * The recipe cards stay Server Components: their checkboxes are plain inputs associated with this
 * component's form through the `form` attribute, which avoids invalid nested forms (each card has
 * its own favorite/trash form). A native `change` listener counts the selection; the action bar
 * appears only when at least one recipe is selected.
 *
 * Choosing the target list and naming a new list now lives on the dedicated
 * `/shopping-list/add` page, reached by the "continue" button (where `?recipeIds=...` is parsed).
 *
 * The same selection can also be filed into a folder right here: "העברה לתיקייה" opens a popup
 * that moves every selected recipe into an existing folder, a new folder, or out of all folders.
 */
export function RecipePicker({
  formId,
  children,
  categories,
}: {
  formId: string;
  children: ReactNode;
  /** The owner's folders, for the bulk "move to folder" popup. */
  categories: PickerCategoryOption[];
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const sync = () => {
      const boxes = root.querySelectorAll<HTMLInputElement>('input[name="recipeIds"]');
      setTotal(boxes.length);
      setCount(
        root.querySelectorAll<HTMLInputElement>('input[name="recipeIds"]:checked').length,
      );
    };

    root.addEventListener("change", sync);
    sync();
    return () => root.removeEventListener("change", sync);
  }, []);

  function setAll(checked: boolean) {
    const root = rootRef.current;
    if (!root) return;

    const boxes = root.querySelectorAll<HTMLInputElement>('input[name="recipeIds"]');
    boxes.forEach((box) => {
      box.checked = checked;
    });
    setCount(checked ? boxes.length : 0);
  }

  function openMove() {
    const root = rootRef.current;
    if (!root) return;

    const ids = Array.from(
      root.querySelectorAll<HTMLInputElement>('input[name="recipeIds"]:checked'),
    ).map((box) => box.value);
    if (ids.length === 0) return;
    setMoveIds(ids);
  }

  function clearSelection() {
    const root = rootRef.current;
    if (!root) return;

    root
      .querySelectorAll<HTMLInputElement>('input[name="recipeIds"]:checked')
      .forEach((box) => {
        box.checked = false;
      });
    setCount(0);
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {/* Selection toolbar sits below the search/filters and above the recipe cards. */}
      <form
        id={formId}
        method="get"
        action="/shopping-list/add"
        className="card flex flex-wrap items-center gap-x-3 gap-y-2 border-accent/25 bg-surface px-3 py-2"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"
          >
            <CartIcon className="size-4" />
          </span>
          <span aria-live="polite" className="text-xs font-medium text-ink sm:text-sm">
            {count > 0 ? he.shoppingList.selectedCount(count) : he.shoppingList.selectedHint}
          </span>
        </div>

        <div className="ms-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 py-1 text-xs"
            onClick={() => setAll(true)}
            disabled={total === 0 || count === total}
          >
            {he.shoppingList.selectAll}
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 py-1 text-xs"
            onClick={() => setAll(false)}
            disabled={count === 0}
          >
            {he.shoppingList.clearSelection}
          </button>
          <button
            type="button"
            className="btn-secondary min-h-9 px-3 py-1 text-xs"
            onClick={openMove}
            disabled={count === 0}
          >
            {he.categories.moveButton}
          </button>
          <button
            type="submit"
            className="btn-primary min-h-9 px-3 py-1 text-xs"
            disabled={count === 0}
          >
            {he.shoppingList.continueToShoppingList}
          </button>
        </div>
      </form>

      {children}

      {moveIds ? (
        <MoveRecipesDialog
          recipeIds={moveIds}
          categories={categories}
          onClose={() => setMoveIds(null)}
          onMoved={() => {
            clearSelection();
            setMoveIds(null);
          }}
        />
      ) : null}
    </div>
  );
}

function MoveRecipesDialog({
  recipeIds,
  categories,
  onClose,
  onMoved,
}: {
  recipeIds: string[];
  categories: PickerCategoryOption[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<MoveRecipesFormState, FormData>(
    moveSelectedRecipesToCategoryAction,
    null,
  );
  const [categoryChoice, setCategoryChoice] = useState(categories[0]?.id ?? "");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (state?.status === "moved") onMoved();
  }, [state, onMoved]);

  const titleId = "move-recipes-dialog-title";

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
          {he.categories.moveTitle}
        </h2>
        <p className="text-sm text-muted">
          {he.shoppingList.selectedCount(recipeIds.length)}
        </p>
        <p className="hint">{he.categories.moveHint}</p>

        {recipeIds.map((recipeId) => (
          <input key={recipeId} type="hidden" name="recipeIds" value={recipeId} />
        ))}

        <div>
          <label className="label" htmlFor="move-category-id">
            {he.categories.moveTargetLabel}
          </label>
          <select
            id="move-category-id"
            name="categoryId"
            className="field"
            value={categoryChoice}
            onChange={(event) => setCategoryChoice(event.target.value)}
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.label ?? category.name}
                {category.isShared
                  ? ` — ${
                      category.sharedBy
                        ? he.categories.sharedBy(category.sharedBy)
                        : he.categories.sharedBadge
                    }`
                  : ""}
              </option>
            ))}
            <option value={NEW_CATEGORY_VALUE}>{he.categories.moveNewOption}</option>
            <option value="">{he.fields.noCategory}</option>
          </select>
        </div>

        {categoryChoice === NEW_CATEGORY_VALUE ? (
          <div>
            <label className="label" htmlFor="move-new-category-name">
              {he.categories.moveNewLabel}
            </label>
            <input
              id="move-new-category-name"
              name="newCategoryName"
              className="field"
              placeholder={he.categories.moveNewPlaceholder}
              maxLength={60}
              required
              autoFocus
            />
          </div>
        ) : null}

        {state?.status === "error" ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {state.message}
          </p>
        ) : null}

        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {he.categories.cancel}
          </button>
          <button type="submit" className="btn-primary" disabled={pending}>
            {pending ? he.categories.moving : he.categories.moveSubmit}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 7H6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="19" r="1.2" />
      <circle cx="17" cy="19" r="1.2" />
    </svg>
  );
}
