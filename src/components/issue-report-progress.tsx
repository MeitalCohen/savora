import type { IssueReportStatus } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

const STEPS: IssueReportStatus[] = ["OPEN", "IN_PROGRESS", "RESOLVED"];

const STEP_STYLES: Record<IssueReportStatus, string> = {
  OPEN: "border-warning/40 bg-warning-soft text-warning",
  IN_PROGRESS: "border-accent/40 bg-accent-soft text-accent",
  RESOLVED: "border-success/40 bg-success-soft text-success",
};

/**
 * Three-step status rail shown to the reporter (and in the request center). Reached steps use
 * their status color and turn into a check mark; the current step gets an accent ring; future
 * steps stay muted.
 */
export function IssueReportProgress({ status }: { status: IssueReportStatus }) {
  const current = STEPS.indexOf(status);

  return (
    <ol
      aria-label={he.contact.progressLabel}
      className="flex w-full flex-wrap items-start gap-x-2 gap-y-3 sm:flex-nowrap"
    >
      {STEPS.map((step, index) => {
        const reached = index <= current;
        const isCurrent = step === status;
        const isLast = index === STEPS.length - 1;

        return (
          <li key={step} className="flex min-w-0 flex-1 items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold transition-colors",
                  reached
                    ? STEP_STYLES[step]
                    : "border-line bg-paper text-muted",
                  isCurrent && "ring-4 ring-offset-1 ring-offset-surface",
                  isCurrent && step === "OPEN" && "ring-warning/20",
                  isCurrent && step === "IN_PROGRESS" && "ring-accent/20",
                  isCurrent && step === "RESOLVED" && "ring-success/20",
                )}
              >
                {index < current ? <CheckIcon className="size-4" /> : index + 1}
              </span>
              <span
                className={cn(
                  "text-center text-[11px] leading-tight sm:text-xs",
                  reached ? "font-semibold text-ink" : "text-muted",
                )}
              >
                {he.contact.progress[step]}
              </span>
            </div>

            {!isLast ? (
              <span
                aria-hidden
                className={cn(
                  "mt-4 h-0.5 min-w-4 flex-1 rounded-full",
                  index < current ? "bg-accent" : "bg-line",
                )}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}
