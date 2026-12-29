import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CollapsePanel } from "@/components/collapse-panel";
import {
  IssueReportCategoryChip,
  IssueReportStatusChip,
  issueReportStatusBorder,
} from "@/components/issue-report-badges";
import { IssueReportProgress } from "@/components/issue-report-progress";
import { IssueReportReplyForm } from "@/components/issue-report-reply-form";
import { IssueReportThread } from "@/components/issue-report-thread";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { getUserIssueReport } from "@/server/contact/service";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: he.contact.conversationTitle };

/**
 * The reporter's view of one request: progress, the full conversation with the admin, and a
 * reply box. Owner-scoped — another user's report resolves to a 404.
 */
export default async function ContactRequestPage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const report = await getUserIssueReport(user.id, id);

  if (!report) notFound();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href="/contact"
          className="text-muted underline underline-offset-2 hover:text-accent"
        >
          {he.contact.backToRequests}
        </Link>
        <IssueReportStatusChip status={report.status} />
        <span className="text-xs text-muted">{formatDateTime(report.createdAt)}</span>
      </div>

      <header
        className={cn(
          "card flex flex-col gap-2 border-s-4 p-4",
          issueReportStatusBorder(report.status),
        )}
      >
        <h1 className="break-words text-2xl font-semibold text-ink">{report.subject}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <IssueReportCategoryChip category={report.category} />
          {report.resolvedAt && report.status === "RESOLVED" ? (
            <span className="text-xs text-success">
              {he.contact.resolvedAt(formatDateTime(report.resolvedAt))}
            </span>
          ) : null}
        </div>
      </header>

      <section className="card flex flex-col gap-2 p-4">
        <h2 className="section-title">{he.contact.progressLabel}</h2>
        <IssueReportProgress status={report.status} />
      </section>

      <section className="card flex flex-col gap-3 p-4">
        <CollapsePanel
          defaultOpen
          summary={<h2 className="section-title">{he.contact.conversationTitle}</h2>}
        >
          <IssueReportThread report={report} viewer="user" />
        </CollapsePanel>
      </section>

      <section className="card flex flex-col gap-3 border-accent/30 p-4">
        <div>
          <h2 className="section-title">{he.contact.replyTitle}</h2>
          <p className="hint">{he.contact.replyHint}</p>
        </div>
        <IssueReportReplyForm
          reportId={report.id}
          mode="USER"
          placeholder={he.contact.replyPlaceholder}
          submitLabel={he.contact.replySubmit}
          submittingLabel={he.contact.replySubmitting}
        />
      </section>
    </div>
  );
}
