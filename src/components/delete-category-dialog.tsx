"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import {
  categorySelectLabel,
  descendantCategoryIds,
  flattenCategoryTree,
} from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import {
  deleteCategoryWithOptionsAction,
  type DeleteCategoryFormState,
} from "@/server/categories/actions";

import { TrashIcon } from "./confirm-action-button";

export type DeletableCategory = {
  id: string;
  name: string;
  parentId: string | null;
  recipeCount: number;
  subtreeRecipeCount: number;
  subfolderCount: number;
};

type CategoryRef = { id: string; name: string; parentId: string | null };

/**
 * Delete-folder popup with a safety flow:
 * - folders with recipes in them (or in their subfolders) warn how many recipes are affected and
 *   ask whether to move them to another folder or leave them without a folder;
 * - folders with no recipes just ask for confirmation;
 * - subfolders are always deleted with their parent, and the dialog says so.
 */
export function DeleteCategoryDialog({
  category,
  categories,
  triggerClassName = "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger",
}: {
  category: DeletableCategory;
  categories: CategoryRef[];
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => setOpen(true)}
        aria-label={`${he.categories.delete}: ${category.name}`}
        title={he.categories.delete}
      >
        <TrashIcon className="size-4" />
      </button>

      {open ? (
        <DeleteCategoryDialogForm
          category={category}
          categories={categories}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Controlled delete-folder dialog body; rendered by the folder menu. */
export function DeleteCategoryDialogForm({
  category,
  categories,
  onClose,
}: {
  category: DeletableCategory;
  categories: CategoryRef[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<DeleteCategoryFormState, FormData>(
    deleteCategoryWithOptionsAction,
    null,
  );

  const removedIds = descendantCategoryIds(categories, category.id);
  const targets = flattenCategoryTree(
    categories.filter((item) => !removedIds.has(item.id)),
  );
  const parentTarget = category.parentId
    ? targets.find((item) => item.id === category.parentId)
    : undefined;
  const [targetId, setTargetId] = useState(
    () => parentTarget?.id ?? targets[0]?.id ?? "",
  );
  const [mode, setMode] = useState<"unfile" | "move">("unfile");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (state?.status === "deleted") onClose();
  }, [state, onClose]);

  const recipeCount = category.subtreeRecipeCount;
  const hasRecipes = recipeCount > 0;
  const canMove = targets.length > 0;
  const titleId = "delete-category-dialog-title";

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
          {hasRecipes ? he.categories.deleteRecipesTitle(category.name) : he.categories.deleteTitle}
        </h2>

        <input type="hidden" name="id" value={category.id} />

        {hasRecipes ? (
          <p className="text-sm leading-relaxed text-muted">
            {he.categories.deleteRecipesWarning(recipeCount)}
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-muted">
            {he.categories.deleteBody(category.name)}
          </p>
        )}

        {category.subfolderCount > 0 ? (
          <p className="rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-xs leading-relaxed text-warning">
            {he.categories.deleteSubfoldersWarning(category.subfolderCount)}
          </p>
        ) : null}

        {hasRecipes ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="label">{he.categories.deleteChoiceTitle}</legend>

            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-line p-3 text-sm text-ink has-[:checked]:border-accent has-[:checked]:bg-accent-soft/40">
              <input
                type="radio"
                name="mode"
                value="move"
                className="mt-1 size-4 accent-accent"
                checked={mode === "move"}
                onChange={() => setMode("move")}
                disabled={!canMove}
              />
              <span className="min-w-0 flex-1">{he.categories.deleteModeMove}</span>
            </label>

            {mode === "move" ? (
              <div className="ps-6">
                <label className="label text-xs" htmlFor="delete-category-target">
                  {he.categories.deleteTargetLabel}
                </label>
                <select
                  id="delete-category-target"
                  name="targetCategoryId"
                  className="field"
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                  required
                >
                  {targets.length === 0 ? (
                    <option value="">{he.categories.deleteTargetPlaceholder}</option>
                  ) : null}
                  {targets.map((target) => (
                    <option key={target.id} value={target.id}>
                      {categorySelectLabel(target.name, target.depth)}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <input type="hidden" name="targetCategoryId" value="" />
            )}

            <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-line p-3 text-sm text-ink has-[:checked]:border-accent has-[:checked]:bg-accent-soft/40">
              <input
                type="radio"
                name="mode"
                value="unfile"
                className="mt-1 size-4 accent-accent"
                checked={mode === "unfile"}
                onChange={() => setMode("unfile")}
              />
              <span className="min-w-0 flex-1">{he.categories.deleteModeUnfile}</span>
            </label>

            {!canMove ? <p className="hint">{he.categories.deleteNoTargets}</p> : null}
          </fieldset>
        ) : (
          <input type="hidden" name="mode" value="unfile" />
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
          <button type="submit" className="btn-danger" disabled={pending}>
            {hasRecipes
              ? mode === "move"
                ? he.categories.deleteMoveConfirm
                : he.categories.deleteUnfileConfirm
              : he.categories.deleteConfirm}
          </button>
        </div>
      </form>
    </dialog>
  );
}
