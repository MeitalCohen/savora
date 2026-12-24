"use client";

import { useRef, useState, type ReactNode } from "react";

import { ConfirmDialog } from "./confirm-dialog";

/**
 * A destructive action behind a confirmation dialog.
 *
 * The hidden form holds the server action + record id; the visible trigger only opens the
 * dialog, and submitting happens on confirm. So nothing is deleted by a single mis-click, and
 * the dialog defaults to "cancel".
 */
export function ConfirmActionButton({
  action,
  id,
  extraFields,
  trigger,
  ariaLabel,
  triggerClassName,
  dialogTitle,
  dialogBody,
  confirmLabel,
  cancelLabel,
}: {
  action: (formData: FormData) => void | Promise<void>;
  id: string;
  /** Additional hidden fields the action needs (e.g. which shopping list to clear). */
  extraFields?: Record<string, string>;
  trigger: ReactNode;
  ariaLabel: string;
  triggerClassName?: string;
  dialogTitle: string;
  dialogBody: string;
  confirmLabel: string;
  cancelLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <form ref={formRef} action={action} className="inline-flex">
        <input type="hidden" name="id" value={id} />
        {extraFields
          ? Object.entries(extraFields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))
          : null}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={ariaLabel}
          title={ariaLabel}
          className={triggerClassName}
        >
          {trigger}
        </button>
      </form>

      <ConfirmDialog
        open={open}
        title={dialogTitle}
        body={dialogBody}
        confirmLabel={confirmLabel}
        cancelLabel={cancelLabel}
        onCancel={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          formRef.current?.requestSubmit();
        }}
      />
    </>
  );
}

export function TrashIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      aria-hidden="true"
      className={className}
    >
      <path
        d="M4 7h16M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M7 7l1 12.5A1.5 1.5 0 0 0 9.5 21h5a1.5 1.5 0 0 0 1.5-1.5L17 7M10 11v6M14 11v6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
