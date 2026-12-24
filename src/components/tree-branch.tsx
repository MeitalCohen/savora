"use client";

import { useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

/**
 * One node in the folder tree: a collapsible branch with a chevron, the node's summary row,
 * and an indented nested list for its subfolders. The nested list draws the tree rails and
 * elbow connectors (via arbitrary variants) so depth is obvious at a glance.
 */
export function TreeBranch({
  summary,
  children,
  defaultOpen = true,
}: {
  summary: ReactNode;
  /** The nested list of child branches; omitted for leaf folders. */
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const hasChildren = Boolean(children);
  const label = open ? he.common.collapse : he.common.expand;

  return (
    <li className="relative">
      <div className="flex items-start gap-1">
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={label}
            title={label}
            className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-lg border border-line bg-paper text-muted transition-colors hover:border-accent hover:text-accent"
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
        ) : (
          <span aria-hidden className="mt-1 size-7 shrink-0" />
        )}

        <div className="min-w-0 flex-1">{summary}</div>
      </div>

      {hasChildren && open ? (
        <ul
          id={panelId}
          className={cn(
            "relative ms-4 mt-1.5 flex flex-col gap-1.5 border-s-2 border-accent/25 ps-3 sm:ms-5 sm:ps-5",
            // Tree rails + horizontal elbows on each direct child, in RTL-aware logical units.
            "[&>li]:relative",
            "[&>li]:before:absolute [&>li]:before:top-4 [&>li]:before:-start-5 [&>li]:before:h-px [&>li]:before:w-5 [&>li]:before:bg-accent/25",
          )}
        >
          {children}
        </ul>
      ) : null}
    </li>
  );
}
