import type { ImportStatus } from "@/generated/prisma/enums";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

const STYLES: Record<ImportStatus, string> = {
  QUEUED: "bg-paper text-muted",
  RUNNING: "bg-accent-soft text-accent",
  COMPLETED: "bg-success-soft text-success",
  FAILED: "bg-danger-soft text-danger",
  BLOCKED: "bg-warning-soft text-warning",
};

export function ImportStatusChip({
  status,
  className,
}: {
  status: ImportStatus;
  className?: string;
}) {
  return <span className={cn("chip", STYLES[status], className)}>{he.import.status[status]}</span>;
}
