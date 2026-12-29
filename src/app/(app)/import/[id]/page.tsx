import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";

import { ImportProgress } from "@/components/import-progress";
import { ImportStatusChip } from "@/components/import-status-chip";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { buildReportHref } from "@/lib/report-link";
import { requireUser } from "@/server/auth/current-user";
import { getImportJob } from "@/server/import/service";
import { recoverPendingImportJob } from "@/server/maintenance/service";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: he.import.title };

/**
 * Read-only import job status. Importing a link is initiated by the Telegram bot (or the bot API);
 * this page exists so links in bot messages and admin activity can show the outcome.
 */
export default async function ImportJobPage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const job = await getImportJob(user.id, id);

  if (!job) notFound();

  const pending = job.status === "QUEUED" || job.status === "RUNNING";
  const failed = job.status === "FAILED" || job.status === "BLOCKED";

  // The browser refreshes this page every 1.5s while the import is pending. Use that moment to
  // reclaim a job whose original `after()` handler died, so an open page can recover on its own.
  if (pending) after(() => recoverPendingImportJob(job.id));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href="/" className="text-muted underline underline-offset-2 hover:text-accent">
          {he.recipe.backToLibrary}
        </Link>
        <ImportStatusChip status={job.status} />
        <span className="text-xs text-muted">
          {he.import.submittedAt} {formatDate(job.createdAt)}
        </span>
      </div>

      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-ink">
          {pending
            ? he.import.progressTitle
            : job.status === "COMPLETED"
              ? he.import.completedTitle
              : he.import.failedTitle}
        </h1>
        <p dir="ltr" className="truncate text-start text-sm text-muted">
          {job.submittedUrl}
        </p>
      </header>

      {pending ? <ImportProgress stage={job.stage} /> : null}

      {job.status === "COMPLETED" ? (
        <section className="card flex flex-col gap-3 p-5">
          <p className="text-sm leading-relaxed text-ink">{he.import.completedBody}</p>
          <div className="flex flex-wrap gap-2">
            {job.recipeId ? (
              <Link href={`/recipes/${job.recipeId}`} className="btn-primary">
                {he.import.openDraft}
              </Link>
            ) : null}
            <Link href="/" className="btn-secondary">
              {he.recipe.backToLibrary}
            </Link>
          </div>
        </section>
      ) : null}

      {failed ? (
        <section className="card flex flex-col gap-3 p-5">
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {job.errorMessage ?? he.errors.genericBody}
          </p>
          <p className="text-sm leading-relaxed text-muted">
            {job.errorCode === "CAPTION_UNAVAILABLE"
              ? he.import.captionUnavailableHint
              : job.errorCode === "RECIPE_NOT_FOUND"
                ? he.import.recipeNotFoundHint
                : job.status === "BLOCKED"
                  ? he.import.blockedHint
                  : job.errorCode === "NO_STRUCTURED_RECIPE"
                    ? he.import.noStructuredHint
                    : he.import.failedHint}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/recipes/new" className="btn-secondary">
              {he.import.manualFallback}
            </Link>
            <Link
              href={buildReportHref({
                source: "IMPORT",
                category: "BUG",
                subject: he.contact.importErrorSubject,
                errorCode: job.errorCode,
                errorMessage: job.errorMessage,
                pageUrl: `/import/${job.id}`,
              })}
              className="btn-ghost"
            >
              {he.contact.reportError}
            </Link>
            <Link href="/" className="btn-ghost">
              {he.recipe.backToLibrary}
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}
