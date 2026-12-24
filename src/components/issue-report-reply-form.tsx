"use client";

import { useActionState } from "react";

import {
  replyToIssueReportAsAdminAction,
  replyToIssueReportAsUserAction,
  type IssueReportReplyState,
} from "@/server/contact/actions";

const initialState: IssueReportReplyState = null;

/**
 * Reply box for a report conversation. `mode` picks the server action (the action itself
 * re-checks authorization). The form is keyed by `okAt` so a successful send remounts it and
 * clears the textarea.
 */
export function IssueReportReplyForm({
  reportId,
  mode,
  placeholder,
  submitLabel,
  submittingLabel,
}: {
  reportId: string;
  mode: "USER" | "ADMIN";
  placeholder: string;
  submitLabel: string;
  submittingLabel: string;
}) {
  const action =
    mode === "ADMIN" ? replyToIssueReportAsAdminAction : replyToIssueReportAsUserAction;
  const [state, formAction, pending] = useActionState(action, initialState);
  const inputId = `reply-${mode.toLowerCase()}-${reportId}`;

  return (
    <form key={state?.okAt ?? 0} action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={reportId} />
      <label className="sr-only" htmlFor={inputId}>
        {submitLabel}
      </label>
      <textarea
        id={inputId}
        name="body"
        className="field min-h-24"
        placeholder={placeholder}
        maxLength={4000}
        required
      />
      {state?.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
          {state.error}
        </p>
      ) : null}
      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? submittingLabel : submitLabel}
        </button>
      </div>
    </form>
  );
}
