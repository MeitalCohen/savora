"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";

import { he } from "@/lib/i18n/he";
import {
  removeCategoryShareAction,
  shareCategoryAction,
  type ShareCategoryFormState,
} from "@/server/categories/actions";

export type CategoryShareView = {
  id: string;
  includeSubfolders: boolean;
  user: { id: string; username: string; displayName: string; email: string };
};

/**
 * Share-folder popup: lists who already has access, lets the owner remove a share, and adds new
 * recipients by email. "Include subfolders" decides whether the whole subtree is shared or just
 * this folder.
 */
export function ShareCategoryDialog({
  category,
  shares,
  trigger,
  triggerClassName = "btn-ghost shrink-0 px-2 py-1 text-xs",
}: {
  category: { id: string; name: string };
  shares: CategoryShareView[];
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
        aria-label={`${he.categories.share}: ${category.name}`}
        title={`${he.categories.share}: ${category.name}`}
      >
        {trigger ?? he.categories.share}
      </button>

      {open ? (
        <ShareCategoryDialogForm
          category={category}
          shares={shares}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Controlled share-folder dialog body; rendered by the folder menu. */
export function ShareCategoryDialogForm({
  category,
  shares,
  onClose,
}: {
  category: { id: string; name: string };
  shares: CategoryShareView[];
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<ShareCategoryFormState, FormData>(
    shareCategoryAction,
    null,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const titleId = "share-category-dialog-title";
  const emailsId = `share-category-emails-${category.id}`;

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
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40"
    >
      <div className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-5">
        <h2 id={titleId} className="text-lg font-semibold text-ink">
          {he.categories.shareTitle(category.name)}
        </h2>
        <p className="text-sm leading-relaxed text-muted">{he.categories.shareHint}</p>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">{he.categories.shareCurrentTitle}</h3>
          {shares.length === 0 ? (
            <p className="hint">{he.categories.shareNone}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
              {shares.map((share) => (
                <li key={share.id} className="flex flex-wrap items-center gap-2 p-2.5 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-ink">{share.user.displayName}</span>
                    <span dir="ltr" className="ms-1 text-xs text-muted">
                      {share.user.email}
                    </span>
                    <span className="chip ms-2 bg-paper px-2 py-0.5 text-[10px] text-muted">
                      {share.includeSubfolders
                        ? he.categories.shareIncludesSubfolders
                        : he.categories.shareOnlyFolder}
                    </span>
                  </span>
                  <form action={removeCategoryShareAction}>
                    <input type="hidden" name="shareId" value={share.id} />
                    <button
                      type="submit"
                      className="btn-ghost min-h-9 px-2 py-1 text-xs text-danger hover:bg-danger-soft"
                      aria-label={he.categories.shareRemoveAria(share.user.displayName)}
                    >
                      {he.categories.shareRemove}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>

        <form
          key={state?.okAt ?? 0}
          action={formAction}
          className="flex flex-col gap-3 border-t border-line pt-3"
        >
          <input type="hidden" name="categoryId" value={category.id} />

          <div>
            <label className="label" htmlFor={emailsId}>
              {he.categories.shareEmailsLabel}
            </label>
            <textarea
              id={emailsId}
              name="emails"
              className="field min-h-20"
              placeholder={he.categories.shareEmailsPlaceholder}
              maxLength={1500}
              required
            />
            <p className="hint">{he.categories.shareEmailsHint}</p>
          </div>

          <label className="flex cursor-pointer items-start gap-2 text-sm text-ink">
            <input
              type="checkbox"
              name="includeSubfolders"
              value="1"
              defaultChecked
              className="mt-1 size-4 accent-accent"
            />
            <span>
              {he.categories.shareIncludeSubfolders}
              <span className="block text-xs leading-relaxed text-muted">
                {he.categories.shareIncludeSubfoldersHint}
              </span>
            </span>
          </label>

          {state?.status === "error" ? (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
              {state.message}
            </p>
          ) : null}
          {state?.status === "shared" ? (
            <p role="status" className="rounded-xl bg-success-soft px-3 py-2 text-sm text-success">
              {state.message}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              {he.categories.cancel}
            </button>
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? he.categories.sharing : he.categories.shareSubmit}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
