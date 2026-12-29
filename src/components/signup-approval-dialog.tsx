"use client";

import { useActionState, useEffect, useRef } from "react";

import { he } from "@/lib/i18n/he";
import {
  requestSignupApprovalAction,
  type SignupApprovalState,
} from "@/server/auth/actions";

const initialState: SignupApprovalState = { error: null, sent: false };

/**
 * Modal shown when signup is closed and the visitor tries to create an account. It asks for the
 * email (prefilled from the signup form) and creates an admin approval request in the Request
 * Center; it never creates an account.
 */
export function SignupApprovalDialog({
  open,
  email,
  username,
  onClose,
}: {
  open: boolean;
  email: string;
  username: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState(
    requestSignupApprovalAction,
    initialState,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="signup-approval-title"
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
        {state.sent ? (
          <>
            <h2 id="signup-approval-title" className="text-lg font-semibold text-ink">
              {he.signup.approval.sentTitle}
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              {he.signup.approval.sentBody}
            </p>
            <div className="mt-2 flex justify-end">
              <button type="button" className="btn-primary" onClick={onClose}>
                {he.signup.approval.close}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="signup-approval-title" className="text-lg font-semibold text-ink">
              {he.signup.approval.title}
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              {he.signup.approval.body}
            </p>

            <form action={formAction} className="flex flex-col gap-3">
              {username ? <input type="hidden" name="username" value={username} /> : null}

              <div>
                <label className="label" htmlFor="signup-approval-email">
                  {he.signup.approval.email}
                </label>
                <input
                  id="signup-approval-email"
                  name="email"
                  type="email"
                  className="field"
                  dir="ltr"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  defaultValue={email}
                  required
                  autoFocus
                />
              </div>

              <div>
                <label className="label" htmlFor="signup-approval-note">
                  {he.signup.approval.note}
                </label>
                <textarea
                  id="signup-approval-note"
                  name="note"
                  className="field min-h-20"
                  maxLength={1000}
                  placeholder={he.signup.approval.notePlaceholder}
                />
              </div>

              {state.error ? (
                <p
                  role="alert"
                  className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"
                >
                  {state.error}
                </p>
              ) : null}

              <div className="mt-2 flex flex-wrap justify-end gap-2">
                <button type="button" className="btn-secondary" onClick={onClose}>
                  {he.signup.approval.cancel}
                </button>
                <button type="submit" className="btn-primary" disabled={pending}>
                  {pending ? he.signup.approval.submitting : he.signup.approval.submit}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </dialog>
  );
}
