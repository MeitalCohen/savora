"use client";

import Link from "next/link";

import { he } from "@/lib/i18n/he";
import { buildReportHref } from "@/lib/report-link";

type ErrorWithDigest = Error & { digest?: string };

/**
 * Root error boundary. Besides retrying, it offers a one-click "report this error" link that
 * carries the error message and the current page to the admin request center. The href is built
 * at click time so the current URL is included; the static href is the no-JS fallback.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: ErrorWithDigest;
  reset: () => void;
}) {
  function reportHref(): string {
    return buildReportHref({
      source: "ERROR_PAGE",
      category: "BUG",
      subject: he.contact.errorSubject,
      errorCode: error.digest ?? null,
      errorMessage: error.message,
      pageUrl: window.location.href,
    });
  }

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="card flex max-w-md flex-col items-center gap-3 p-8 text-center">
        <h1 className="text-xl font-semibold text-ink">{he.errors.genericTitle}</h1>
        <p className="text-sm text-muted">{he.errors.genericBody}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="btn-primary" onClick={reset}>
            {he.errors.retry}
          </button>
          <Link
            href="/contact?source=ERROR_PAGE"
            className="btn-secondary"
            onClick={(event) => {
              event.preventDefault();
              window.location.href = reportHref();
            }}
          >
            {he.contact.reportError}
          </Link>
        </div>
      </div>
    </div>
  );
}
