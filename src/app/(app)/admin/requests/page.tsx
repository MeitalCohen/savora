import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { CollapsePanel } from "@/components/collapse-panel";
import { CollapsibleSearchPanel } from "@/components/collapsible-search-panel";
import { CollapsibleText } from "@/components/collapsible-text";
import {
  IssueReportCategoryChip,
  IssueReportStatusChip,
  issueReportStatusBorder,
} from "@/components/issue-report-badges";
import { IssueReportProgress } from "@/components/issue-report-progress";
import { IssueReportReplyForm } from "@/components/issue-report-reply-form";
import { IssueReportThread } from "@/components/issue-report-thread";
import { NumberedPagination } from "@/components/numbered-pagination";
import type { IssueReportStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { endOfZonedDay, formatDateTime, startOfZonedDay } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { isSearchPanelCollapsed, searchPanelCookieName } from "@/lib/search-panel";
import { listAdminUsers } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";
import {
  saveIssueReportNoteAction,
  updateIssueReportStatusAction,
} from "@/server/contact/actions";
import {
  ISSUE_REPORT_CATEGORIES,
  ISSUE_REPORT_PAGE_SIZE,
  ISSUE_REPORT_PAGE_SIZES,
  ISSUE_REPORT_STATUSES,
  parseIssueReportQuery,
} from "@/server/contact/schema";
import { listIssueReports, type IssueReportItemDto } from "@/server/contact/service";

export const metadata: Metadata = { title: he.admin.requests.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function sourceLabel(source: string): string {
  const labels = he.admin.requests.source;
  return source in labels
    ? labels[source as keyof typeof labels]
    : he.admin.requests.source.MANUAL;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

/**
 * Admin Request Center: every "report an issue / contact us" submission, with the error
 * context captured by the form. Admins can filter, change status, and keep an internal note.
 */
export default async function AdminRequestsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const query = parseIssueReportQuery(await searchParams);

  const hasFilters =
    query.status !== "all" ||
    query.category !== "all" ||
    Boolean(query.userId) ||
    Boolean(query.from) ||
    Boolean(query.to);
  const searchPanelOpen = !isSearchPanelCollapsed(
    (await cookies()).get(searchPanelCookieName("admin-requests"))?.value,
  );

  const [reports, users] = await Promise.all([
    listIssueReports({
      status: query.status,
      category: query.category,
      userId: query.userId || null,
      from: startOfZonedDay(query.from),
      to: endOfZonedDay(query.to),
      page: query.page,
      pageSize: query.pageSize,
    }),
    listAdminUsers(),
  ]);

  function buildHref(page: number): string {
    const params = new URLSearchParams();
    if (query.status !== "all") params.set("status", query.status);
    if (query.category !== "all") params.set("category", query.category);
    if (query.userId) params.set("userId", query.userId);
    if (query.from) params.set("from", query.from);
    if (query.to) params.set("to", query.to);
    if (query.pageSize !== ISSUE_REPORT_PAGE_SIZE) {
      params.set("pageSize", String(query.pageSize));
    }
    if (page > 1) params.set("page", String(page));

    const search = params.toString();
    return search ? `/admin/requests?${search}` : "/admin/requests";
  }

  const cards = [
    {
      label: he.admin.requests.stats.total,
      value: reports.counts.total,
      border: "border-s-line",
      valueClass: "text-ink",
    },
    {
      label: he.admin.requests.stats.open,
      value: reports.counts.open,
      border: "border-s-warning",
      valueClass: "text-warning",
    },
    {
      label: he.admin.requests.stats.inProgress,
      value: reports.counts.inProgress,
      border: "border-s-accent",
      valueClass: "text-accent",
    },
    {
      label: he.admin.requests.stats.resolved,
      value: reports.counts.resolved,
      border: "border-s-success",
      valueClass: "text-success",
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.requests.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.requests.subtitle}</p>
      </header>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map((card) => (
          <li
            key={card.label}
            className={cn("card flex flex-col gap-1 border-s-4 p-4", card.border)}
          >
            <span className="text-xs text-muted">{card.label}</span>
            <span
              className={cn(
                "text-2xl font-semibold tabular-nums",
                card.valueClass,
              )}
            >
              {card.value}
            </span>
          </li>
        ))}
      </ul>

      {/* Keyed by the active query: uncontrolled inputs must remount on navigation. */}
      <CollapsibleSearchPanel
        id="admin-requests"
        title={he.admin.requests.filters.title}
        defaultOpen={searchPanelOpen}
        active={hasFilters}
      >
        <form
          key={`${query.status}|${query.category}|${query.userId}|${query.from}|${query.to}|${query.pageSize}`}
          method="get"
          className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:flex-wrap sm:items-end"
        >
          <div>
            <label className="label" htmlFor="status">
              {he.admin.requests.filters.status}
            </label>
            <select id="status" name="status" className="field" defaultValue={query.status}>
              <option value="all">{he.admin.requests.filters.allStatuses}</option>
              {ISSUE_REPORT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {he.admin.requests.status[status]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="category">
              {he.admin.requests.filters.category}
            </label>
            <select id="category" name="category" className="field" defaultValue={query.category}>
              <option value="all">{he.admin.requests.filters.allCategories}</option>
              {ISSUE_REPORT_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {he.admin.requests.category[category]}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0 flex-1 sm:min-w-48">
            <label className="label" htmlFor="userId">
              {he.admin.requests.filters.user}
            </label>
            <select id="userId" name="userId" className="field" defaultValue={query.userId}>
              <option value="">{he.admin.requests.filters.allUsers}</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.displayName} (@{user.username})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="from">
              {he.admin.requests.filters.from}
            </label>
            <input id="from" name="from" type="date" className="field" defaultValue={query.from} />
          </div>

          <div>
            <label className="label" htmlFor="to">
              {he.admin.requests.filters.to}
            </label>
            <input id="to" name="to" type="date" className="field" defaultValue={query.to} />
          </div>

          <div>
            <label className="label" htmlFor="pageSize">
              {he.admin.requests.filters.pageSize}
            </label>
            <select
              id="pageSize"
              name="pageSize"
              className="field"
              defaultValue={String(query.pageSize)}
            >
              {ISSUE_REPORT_PAGE_SIZES.map((size) => (
                <option key={size} value={String(size)}>
                  {size}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button type="submit" className="btn-primary">
              {he.admin.requests.filters.apply}
            </button>
            <Link href="/admin/requests" className="btn-ghost">
              {he.admin.requests.filters.clear}
            </Link>
          </div>
        </form>
      </CollapsibleSearchPanel>

      {reports.items.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
          <p className="text-sm text-muted">{he.admin.requests.empty}</p>
          <p className="max-w-md text-xs text-muted">{he.admin.requests.emptyHint}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {reports.items.map((report) => (
            <li key={report.id} id={`request-${report.id}`} className="scroll-mt-24">
              <RequestCard report={report} />
            </li>
          ))}
        </ul>
      )}

      <NumberedPagination
        page={reports.page}
        pageCount={reports.pageCount}
        total={reports.total}
        buildHref={buildHref}
      />
    </div>
  );
}

function RequestCard({ report }: { report: IssueReportItemDto }) {
  const hasContext = Boolean(
    report.pageUrl || report.errorCode || report.errorMessage || report.userAgent,
  );

  const preview =
    report.message.length > 120 ? `${report.message.slice(0, 120).trimEnd()}…` : report.message;

  return (
    <article
      className={cn(
        "card flex flex-col gap-3 border-s-4 p-4",
        issueReportStatusBorder(report.status),
      )}
    >
      <CollapsePanel
        defaultOpen={report.status !== "RESOLVED"}
        summary={
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <IssueReportStatusChip status={report.status} />
              <IssueReportCategoryChip category={report.category} />
              <span className="text-xs text-muted">{sourceLabel(report.source)}</span>

              {report.reporter ? (
                <Link
                  href={`/admin/users/${report.reporter.id}`}
                  className="text-sm font-medium text-ink underline underline-offset-2 hover:text-accent"
                >
                  {report.reporter.displayName} (@{report.reporter.username})
                </Link>
              ) : (
                <span className="text-sm text-muted">{he.admin.requests.unknownUser}</span>
              )}

              <time dateTime={report.createdAt} className="ms-auto text-xs text-muted">
                {formatDateTime(report.createdAt)}
              </time>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-base font-semibold text-ink">{report.subject}</h2>
              {report.messages.length > 0 ? (
                <span className="chip bg-paper text-[11px] text-muted">
                  {he.contact.repliesCount(report.messages.length)}
                </span>
              ) : null}
            </div>

            <p className="truncate text-xs text-muted">{preview}</p>
            <IssueReportProgress status={report.status} />
          </div>
        }
      >
      {hasContext ? (
        <dl className="flex flex-col gap-1 rounded-xl border border-line bg-paper/60 p-3 text-xs">
          {report.pageUrl ? (
            <div className="flex flex-wrap gap-2">
              <dt className="shrink-0 text-muted">{he.admin.requests.context.page}</dt>
              <dd className="min-w-0 break-all">
                {isHttpUrl(report.pageUrl) ? (
                  <a
                    href={report.pageUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    dir="ltr"
                    className="text-accent underline underline-offset-2"
                  >
                    {report.pageUrl}
                  </a>
                ) : (
                  <span dir="ltr" className="text-ink">
                    {report.pageUrl}
                  </span>
                )}
              </dd>
            </div>
          ) : null}
          {report.errorCode ? (
            <div className="flex flex-wrap gap-2">
              <dt className="shrink-0 text-muted">{he.admin.requests.context.errorCode}</dt>
              <dd dir="ltr" className="min-w-0 break-all font-mono text-ink">
                {report.errorCode}
              </dd>
            </div>
          ) : null}
          {report.errorMessage ? (
            <div className="flex flex-wrap gap-2">
              <dt className="shrink-0 text-muted">{he.admin.requests.context.errorMessage}</dt>
              <dd className="min-w-0">
                <CollapsibleText text={report.errorMessage} limit={300} />
              </dd>
            </div>
          ) : null}
          {report.userAgent ? (
            <div className="flex flex-wrap gap-2">
              <dt className="shrink-0 text-muted">{he.admin.requests.context.userAgent}</dt>
              <dd dir="ltr" className="min-w-0 break-all text-muted">
                {report.userAgent}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium text-muted">
          {he.admin.requests.conversationTitle}
        </h3>
        <IssueReportThread report={report} viewer="admin" />
      </div>

      {report.status === "RESOLVED" && report.resolvedAt ? (
        <p className="text-xs text-muted">
          {report.resolvedBy
            ? he.admin.requests.resolvedBy(report.resolvedBy.displayName)
            : he.admin.requests.status.RESOLVED}{" "}
          · {formatDateTime(report.resolvedAt)}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {report.status !== "IN_PROGRESS" && report.status !== "RESOLVED" ? (
          <StatusForm id={report.id} status="IN_PROGRESS" label={he.admin.requests.actions.start} />
        ) : null}
        {report.status !== "RESOLVED" ? (
          <StatusForm id={report.id} status="RESOLVED" label={he.admin.requests.actions.resolve} />
        ) : null}
        {report.status !== "OPEN" ? (
          <StatusForm id={report.id} status="OPEN" label={he.admin.requests.actions.reopen} />
        ) : null}
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-accent/25 bg-accent-soft/25 p-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <span aria-hidden className="size-2 rounded-full bg-accent" />
          {he.admin.requests.replyTitle}
        </h3>
        <IssueReportReplyForm
          reportId={report.id}
          mode="ADMIN"
          placeholder={he.admin.requests.replyPlaceholder}
          submitLabel={he.admin.requests.sendReply}
          submittingLabel={he.admin.requests.sendingReply}
        />
      </div>

      <form
        action={saveIssueReportNoteAction}
        className="flex flex-col gap-2 rounded-xl border border-line bg-paper/40 p-3"
      >
        <input type="hidden" name="id" value={report.id} />
        <label className="label" htmlFor={`note-${report.id}`}>
          {he.admin.requests.noteLabel}
        </label>
        <textarea
          id={`note-${report.id}`}
          name="note"
          className="field min-h-20"
          defaultValue={report.adminNote ?? ""}
          placeholder={he.admin.requests.notePlaceholder}
          maxLength={2000}
        />
        <div>
          <button type="submit" className="btn-secondary">
            {he.admin.requests.saveNote}
          </button>
        </div>
      </form>
      </CollapsePanel>
    </article>
  );
}

function StatusForm({
  id,
  status,
  label,
}: {
  id: string;
  status: IssueReportStatus;
  label: string;
}) {
  return (
    <form action={updateIssueReportStatusAction}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button
        type="submit"
        className={status === "RESOLVED" ? "btn-primary" : "btn-secondary"}
      >
        {label}
      </button>
    </form>
  );
}
