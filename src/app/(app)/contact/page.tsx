import type { Metadata } from "next";
import Link from "next/link";

import {
  IssueReportCategoryChip,
  IssueReportStatusChip,
  issueReportStatusBorder,
} from "@/components/issue-report-badges";
import { NumberedPagination } from "@/components/numbered-pagination";
import { ReportIssueForm } from "@/components/report-issue-form";
import type { IssueReportCategory } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { ISSUE_REPORT_SOURCES, type IssueReportSource } from "@/lib/report-link";
import { requireUser } from "@/server/auth/current-user";
import { ISSUE_REPORT_CATEGORIES } from "@/server/contact/schema";
import { listUserIssueReports } from "@/server/contact/service";

export const metadata: Metadata = { title: he.contact.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function pickCategory(raw: string): IssueReportCategory {
  return ISSUE_REPORT_CATEGORIES.includes(raw as IssueReportCategory)
    ? (raw as IssueReportCategory)
    : "OTHER";
}

function pickSource(raw: string): IssueReportSource {
  return ISSUE_REPORT_SOURCES.includes(raw as IssueReportSource)
    ? (raw as IssueReportSource)
    : "MANUAL";
}

function pageFromParams(params: Record<string, string | string[] | undefined>): number {
  const parsed = Number.parseInt(first(params.page), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function defaultSubject(source: IssueReportSource, explicit: string): string {
  if (explicit) return explicit;
  if (source === "IMPORT") return he.contact.importErrorSubject;
  if (source === "CONVERSATION_IMPORT") return he.contact.conversationErrorSubject;
  if (source === "ERROR_PAGE") return he.contact.errorSubject;
  return "";
}

/**
 * "Contact us / report an issue" plus the signed-in user's own request history. The form can be
 * opened with `?source=...&errorCode=...` (from the error boundary or a failed import) so the
 * error context is attached automatically.
 */
export default async function ContactPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const reports = await listUserIssueReports(user.id, { page: pageFromParams(params) });

  const source = pickSource(first(params.source));
  const explicitSubject = first(params.subject).trim().slice(0, 150);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.contact.title}</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">
          {he.contact.subtitle}
        </p>
      </header>

      <ReportIssueForm
        defaults={{
          category: pickCategory(first(params.category)),
          source,
          subject: defaultSubject(source, explicitSubject),
          pageUrl: first(params.pageUrl).trim().slice(0, 1000),
          errorCode: first(params.errorCode).trim().slice(0, 100),
          errorMessage: first(params.errorMessage).trim().slice(0, 2000),
        }}
      />

      <section className="flex flex-col gap-2">
        <h2 className="section-title">{he.contact.myRequestsTitle}</h2>
        {reports.items.length === 0 ? (
          <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
            {he.contact.myRequestsEmpty}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {reports.items.map((report) => (
              <li key={report.id}>
                <Link
                  href={`/contact/${report.id}`}
                  className={cn(
                    "card flex flex-wrap items-center gap-2 border-s-4 p-3 transition-colors hover:border-accent",
                    issueReportStatusBorder(report.status),
                  )}
                >
                  <IssueReportStatusChip status={report.status} />
                  <span className="min-w-0 break-words font-medium text-ink">
                    {report.subject}
                  </span>
                  <IssueReportCategoryChip
                    category={report.category}
                    className="text-[11px]"
                  />
                  {report.lastMessage?.authorRole === "ADMIN" ? (
                    <span className="chip bg-accent-soft text-accent">
                      {he.contact.adminReplied}
                    </span>
                  ) : null}
                  {report.replyCount > 0 ? (
                    <span className="text-xs text-muted">
                      {he.contact.repliesCount(report.replyCount)}
                    </span>
                  ) : null}
                  <time dateTime={report.updatedAt} className="ms-auto text-xs text-muted">
                    {formatDateTime(report.updatedAt)}
                  </time>
                  <span className="text-xs font-medium text-accent">
                    {he.contact.viewConversation}
                  </span>
                  {report.lastMessage ? (
                    <p className="w-full truncate text-xs text-muted">
                      {report.lastMessage.authorRole === "ADMIN"
                        ? `${he.contact.adminLabel}: `
                        : ""}
                      {report.lastMessage.body}
                    </p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <NumberedPagination
          page={reports.page}
          pageCount={reports.pageCount}
          total={reports.total}
          buildHref={(page) => (page <= 1 ? "/contact" : `/contact?page=${page}`)}
        />
      </section>
    </div>
  );
}
