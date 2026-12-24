import type { IssueReportAuthorRole } from "@/generated/prisma/enums";
import { CollapsibleText } from "@/components/collapsible-text";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import type { IssueReportItemDto } from "@/server/contact/service";

type ThreadEntry = {
  id: string;
  role: IssueReportAuthorRole;
  authorName: string;
  body: string;
  createdAt: string;
};

/**
 * One report conversation: the original report is the first user message, followed by the
 * replies in chronological order. The reporter's side sits on the paper bubble, the admin's
 * replies on the accent bubble, with a role chip and avatar initial for quick scanning.
 */
export function IssueReportThread({
  report,
  viewer,
}: {
  report: Pick<IssueReportItemDto, "id" | "message" | "createdAt" | "reporter" | "messages">;
  viewer: "user" | "admin";
}) {
  const entries: ThreadEntry[] = [
    {
      id: `report-${report.id}`,
      role: "USER",
      authorName: report.reporter?.displayName ?? he.contact.deletedUser,
      body: report.message,
      createdAt: report.createdAt,
    },
    ...report.messages.map((message) => ({
      id: message.id,
      role: message.authorRole,
      authorName:
        message.authorRole === "ADMIN"
          ? (message.author?.displayName ?? he.contact.adminLabel)
          : (message.author?.displayName ??
            report.reporter?.displayName ??
            he.contact.deletedUser),
      body: message.body,
      createdAt: message.createdAt,
    })),
  ];

  return (
    <ul className="flex flex-col gap-3">
      {entries.map((entry) => {
        const isAdmin = entry.role === "ADMIN";
        const isOwn =
          (entry.role === "USER" && viewer === "user") ||
          (entry.role === "ADMIN" && viewer === "admin");
        const initial = entry.authorName.trim().charAt(0).toUpperCase() || "?";
        const showName = !isAdmin || entry.authorName !== he.contact.adminLabel;

        return (
          <li
            key={entry.id}
            className={cn(
              "flex max-w-[92%] flex-col gap-1.5 rounded-2xl border p-3 shadow-[0_1px_2px_rgb(34_29_24/0.04)]",
              isAdmin
                ? "self-end border-accent/30 bg-accent-soft/80"
                : "self-start border-line bg-surface",
            )}
          >
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                  isAdmin
                    ? "bg-accent text-on-accent"
                    : "border border-line bg-paper text-muted",
                )}
              >
                {initial}
              </span>
              {showName ? (
                <span className="max-w-40 truncate font-semibold text-ink">
                  {entry.authorName}
                </span>
              ) : null}
              <span
                className={cn(
                  "chip px-2 py-0.5 text-[10px]",
                  isAdmin
                    ? "bg-accent-soft text-accent"
                    : "border border-line bg-paper text-muted",
                )}
              >
                {isAdmin ? he.contact.adminLabel : he.contact.roleUser}
              </span>
              {isOwn ? (
                <span className="chip bg-surface px-2 py-0.5 text-[10px] text-muted">
                  {he.contact.youLabel}
                </span>
              ) : null}
              <time dateTime={entry.createdAt} className="ms-auto text-[11px] text-muted">
                {formatDateTime(entry.createdAt)}
              </time>
            </div>
            <CollapsibleText text={entry.body} limit={400} />
          </li>
        );
      })}
    </ul>
  );
}
