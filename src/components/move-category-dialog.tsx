"use client";

import { useActionState, useEffect, useRef } from "react";

import {
  categorySelectLabel,
  descendantCategoryIds,
  flattenCategoryTree,
} from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import {
  moveCategoryAction,
  type MoveCategoryFormState,
} from "@/server/categories/actions";

type CategoryRef = { id: string; name: string; parentId: string | null };

/**
 * Controlled "move folder" popup. The select excludes the folder itself and its whole subtree, so
 * the move can never create a cycle; the service re-checks the same rule on the server.
 */
export function MoveCategoryDialogForm({
  category,
  categories,
  onClose,
}: {
  category: CategoryRef;
  categories: CategoryRef[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<MoveCategoryFormState, FormData>(
    moveCategoryAction,
    null,
  );

  const excluded = descendantCategoryIds(categories, category.id);
  const targets = flattenCategoryTree(categories.filter((item) => !excluded.has(item.id)));

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (state?.status === "moved") onClose();
  }, [state, onClose]);

  const titleId = "move-category-dialog-title";
  const selectId = `move-category-parent-${category.id}`;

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
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {he.categories.moveFolderTitle}
          </h2>
          <p className="hint">{he.categories.moveFolderHint}</p>
        </div>

        <input type="hidden" name="id" value={category.id} />

        <div>
          <label className="label" htmlFor={selectId}>
            {he.categories.moveFolderTargetLabel}
          </label>
          <select
            id={selectId}
            name="parentId"
            className="field"
            defaultValue={category.parentId ?? ""}
          >
            <option value="">{he.categories.noParent}</option>
            {targets.map((target) => (
              <option key={target.id} value={target.id}>
                {categorySelectLabel(target.name, target.depth)}
              </option>
            ))}
          </select>
        </div>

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
            {pending ? he.categories.movingFolder : he.categories.moveFolderSubmit}
          </button>
        </div>
      </form>
    </dialog>
  );
}
