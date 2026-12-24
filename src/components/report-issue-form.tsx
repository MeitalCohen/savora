"use client";

import Link from "next/link";
import { useActionState } from "react";

import type { IssueReportCategory } from "@/generated/prisma/enums";
import { he } from "@/lib/i18n/he";
import type { IssueReportSource } from "@/lib/report-link";
import { submitIssueReportAction, type IssueReportFormState } from "@/server/contact/actions";

const initialState: IssueReportFormState = null;

const CATEGORY_OPTIONS: IssueReportCategory[] = ["BUG", "CONTENT", "SUGGESTION", "OTHER"];

export type ReportIssueDefaults = {
  category: IssueReportCategory;
  source: IssueReportSource;
  subject: string;
  pageUrl: string;
  errorCode: string;
  errorMessage: string;
};

/**
 * The "contact us / report an issue" form. Captured error context (page, code, message) rides
 * along in hidden fields so the admin sees exactly what the user saw, without them retyping it.
 */
export function ReportIssueForm({ defaults }: { defaults: ReportIssueDefaults }) {
  const [state, formAction, pending] = useActionState(submitIssueReportAction, initialState);

  const attached = Boolean(
    defaults.errorMessage || defaults.errorCode || defaults.pageUrl,
  );

  return (
    <form action={formAction} className="card flex flex-col gap-4 p-5">
      <input type="hidden" name="source" value={defaults.source} />
      <input type="hidden" name="pageUrl" value={defaults.pageUrl} />
      <input type="hidden" name="errorCode" value={defaults.errorCode} />
      <input type="hidden" name="errorMessage" value={defaults.errorMessage} />

      <div>
        <label className="label" htmlFor="contact-category">
          {he.contact.category}
        </label>
        <select
          id="contact-category"
          name="category"
          className="field"
          defaultValue={defaults.category}
        >
          {CATEGORY_OPTIONS.map((category) => (
            <option key={category} value={category}>
              {he.contact.categoryLabel[category]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="label" htmlFor="contact-subject">
          {he.contact.subject}
        </label>
        <input
          id="contact-subject"
          name="subject"
          className="field"
          defaultValue={defaults.subject}
          placeholder={he.contact.subjectPlaceholder}
          maxLength={150}
          required
        />
      </div>

      <div>
        <label className="label" htmlFor="contact-message">
          {he.contact.message}
        </label>
        <textarea
          id="contact-message"
          name="message"
          className="field min-h-32"
          placeholder={he.contact.messagePlaceholder}
          maxLength={4000}
          required
        />
      </div>

      {attached ? (
        <section className="rounded-xl border border-line bg-paper/60 p-3 text-xs">
          <h2 className="font-medium text-ink">{he.contact.attachedTitle}</h2>
          <p className="mt-1 text-muted">{he.contact.attachedHint}</p>
          <dl className="mt-2 flex flex-col gap-1">
            {defaults.pageUrl ? (
              <div className="flex flex-wrap gap-2">
                <dt className="shrink-0 text-muted">{he.contact.attachedPage}</dt>
                <dd dir="ltr" className="min-w-0 break-all text-ink">
                  {defaults.pageUrl}
                </dd>
              </div>
            ) : null}
            {defaults.errorCode ? (
              <div className="flex flex-wrap gap-2">
                <dt className="shrink-0 text-muted">{he.contact.attachedErrorCode}</dt>
                <dd dir="ltr" className="min-w-0 break-all font-mono text-ink">
                  {defaults.errorCode}
                </dd>
              </div>
            ) : null}
            {defaults.errorMessage ? (
              <div className="flex flex-wrap gap-2">
                <dt className="shrink-0 text-muted">
                  {he.contact.attachedErrorMessage}
                </dt>
                <dd className="min-w-0 whitespace-pre-wrap break-words text-ink">
                  {defaults.errorMessage}
                </dd>
              </div>
            ) : null}
            {defaults.source !== "MANUAL" ? (
              <div className="flex flex-wrap gap-2">
                <dt className="shrink-0 text-muted">
                  {he.contact.attachedSource}
                </dt>
                <dd className="min-w-0 text-ink">
                  {he.contact.sourceLabel[defaults.source]}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}

      {state?.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.contact.submitting : he.contact.submit}
        </button>
        <Link href="/" className="btn-ghost">
          {he.contact.backToLibrary}
        </Link>
      </div>
    </form>
  );
}
