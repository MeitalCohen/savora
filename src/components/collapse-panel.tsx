"use client";

import { useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

/**
 * Collapsible panel used by the Request Center cards and the user's conversation view.
 * The summary (status chips, subject, reporter) stays visible while the toggle hides the
 * heavier body (error context, conversation, reply forms, notes).
 */
export function CollapsePanel({
  defaultOpen = true,
  summary,
  children,
}: {
  defaultOpen?: boolean;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const label = open ? he.common.collapse : he.common.expand;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={label}
          title={label}
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-paper text-muted transition-colors hover:border-accent hover:text-accent"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className={cn("size-4 transition-transform", open ? "rotate-0" : "-rotate-90")}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">{summary}</div>
      </div>

      {open ? (
        <div id={panelId} className="flex flex-col gap-3">
          {children}
        </div>
      ) : null}
    </div>
  );
}
