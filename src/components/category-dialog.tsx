"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";

import {
  categorySelectLabel,
  flattenCategoryTree,
} from "@/lib/categories";
import { he } from "@/lib/i18n/he";
import {
  createCategoryAction,
  renameCategoryAction,
  type CategoryFormState,
} from "@/server/categories/actions";

export type CategoryRef = { id: string; name: string; parentId?: string | null };

/**
 * "New folder" button + native popup. The popup content is mounted only while open, so every
 * open starts with fresh form state (no stale error/success from the previous attempt).
 * Pass `parentId` to preselect a parent folder when creating a subfolder from a folder card.
 */
export function NewCategoryDialog({
  label,
  trigger,
  triggerClassName = "btn-primary",
  categories = [],
  parentId = null,
}: {
  label?: string;
  /** Custom trigger content (e.g. an icon); `label` still supplies the accessible name. */
  trigger?: ReactNode;
  triggerClassName?: string;
  categories?: CategoryRef[];
  parentId?: string | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => setOpen(true)}
        aria-label={label ?? he.categories.new}
        title={label ?? he.categories.new}
      >
        {trigger ?? label ?? he.categories.new}
      </button>

      {open ? (
        <CategoryDialogForm
          mode="create"
          categories={categories}
          parentId={parentId}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** "Rename" trigger + popup for one existing folder. */
export function RenameCategoryDialog({
  category,
  triggerLabel,
  trigger,
  triggerClassName = "btn-ghost",
}: {
  category: CategoryRef;
  triggerLabel?: string;
  /** Custom trigger content (e.g. an icon); the accessible name still includes the folder. */
  trigger?: ReactNode;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => setOpen(true)}
        aria-label={`${he.categories.rename}: ${category.name}`}
        title={`${he.categories.rename}: ${category.name}`}
      >
        {trigger ?? triggerLabel ?? he.categories.rename}
      </button>

      {open ? (
        <CategoryDialogForm
          mode="rename"
          category={category}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Controlled create/rename dialog body; rendered by the header button and the folder menu. */
export function CategoryDialogForm({
  mode,
  category,
  categories = [],
  parentId = null,
  onClose,
}: {
  mode: "create" | "rename";
  category?: CategoryRef;
  categories?: CategoryRef[];
  parentId?: string | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<CategoryFormState, FormData>(
    mode === "create" ? createCategoryAction : renameCategoryAction,
    null,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (state && state.status !== "error") onClose();
  }, [state, onClose]);

  const titleId = "category-dialog-title";
  const parentOptions = flattenCategoryTree(
    categories.map((item) => ({
      id: item.id,
      name: item.name,
      parentId: item.parentId ?? null,
    })),
  );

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
          {mode === "create"
            ? parentId
              ? he.categories.newSubfolderTitle
              : he.categories.newTitle
            : he.categories.renameTitle}
        </h2>

        {category ? <input type="hidden" name="id" value={category.id} /> : null}

        <div>
          <label className="label" htmlFor="category-dialog-name">
            {he.categories.nameLabel}
          </label>
          <input
            id="category-dialog-name"
            name="name"
            className="field"
            defaultValue={category?.name ?? ""}
            placeholder={he.categories.namePlaceholder}
            maxLength={60}
            required
            autoFocus
          />
          {mode === "create" ? <p className="hint">{he.categories.newHint}</p> : null}
        </div>

        {mode === "create" ? (
          <div>
            <label className="label" htmlFor="category-dialog-parent">
              {he.categories.parentLabel}
            </label>
            <select
              id="category-dialog-parent"
              name="parentId"
              className="field"
              defaultValue={parentId ?? ""}
            >
              <option value="">{he.categories.noParent}</option>
              {parentOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {categorySelectLabel(option.name, option.depth)}
                </option>
              ))}
            </select>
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
            {mode === "create"
              ? pending
                ? he.categories.creating
                : he.categories.create
              : pending
                ? he.categories.renaming
                : he.categories.renameSave}
          </button>
        </div>
      </form>
    </dialog>
  );
}
