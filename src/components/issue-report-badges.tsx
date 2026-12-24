import type { IssueReportCategory, IssueReportStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

/**
 * Colored badges and accent classes for issue reports. Kept in one place so the admin Request
 * Center and the user's own request pages always show the same status colors:
 * open = warning (amber), in progress = accent (orange), resolved = success (green).
 */
const STATUS_STYLES: Record<
  IssueReportStatus,
  { chip: string; dot: string; border: string; value: string }
> = {
  OPEN: {
    chip: "border-warning/30 bg-warning-soft text-warning",
    dot: "bg-warning",
    border: "border-s-warning",
    value: "text-warning",
  },
  IN_PROGRESS: {
    chip: "border-accent/30 bg-accent-soft text-accent",
    dot: "bg-accent",
    border: "border-s-accent",
    value: "text-accent",
  },
  RESOLVED: {
    chip: "border-success/30 bg-success-soft text-success",
    dot: "bg-success",
    border: "border-s-success",
    value: "text-success",
  },
};

const CATEGORY_STYLES: Record<IssueReportCategory, string> = {
  BUG: "bg-danger-soft text-danger",
  CONTENT: "bg-warning-soft text-warning",
  SUGGESTION: "bg-accent-soft text-accent",
  OTHER: "bg-paper text-muted",
};

export function IssueReportStatusChip({
  status,
  className,
}: {
  status: IssueReportStatus;
  className?: string;
}) {
  const styles = STATUS_STYLES[status];
  return (
    <span className={cn("chip border font-semibold", styles.chip, className)}>
      <span aria-hidden className={cn("size-2 rounded-full", styles.dot)} />
      {he.contact.status[status]}
    </span>
  );
}

export function IssueReportCategoryChip({
  category,
  className,
}: {
  category: IssueReportCategory;
  className?: string;
}) {
  return (
    <span className={cn("chip", CATEGORY_STYLES[category], className)}>
      {he.contact.categoryLabel[category]}
    </span>
  );
}

/** Inline-start border accent for a report card (colored by status). */
export function issueReportStatusBorder(status: IssueReportStatus): string {
  return STATUS_STYLES[status].border;
}

/** Text color for a status value (e.g. the stats cards). */
export function issueReportStatusValueClass(status: IssueReportStatus): string {
  return STATUS_STYLES[status].value;
}
