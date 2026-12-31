"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

/**
 * One node in the folder tree.
 *
 * The whole card is a link to the folder's recipes; the small chevron inside the card is a
 * separate control that expands or collapses its subfolders. The nested list draws the tree
 * rails and elbow connectors (via arbitrary variants) so depth is obvious at a glance.
 */
export function TreeBranch({
  href,
  label,
  summary,
  children,
  depth = 0,
  defaultOpen = true,
}: {
  href: string;
  /** Accessible name for the row link (for example "Open recipes: Cakes"). */
  label: string;
  summary: ReactNode;
  /** The nested list of child branches; omitted for leaf folders. */
  children?: ReactNode;
  depth?: number;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const hasChildren = Boolean(children);
  const toggleLabel = open ? he.common.collapse : he.common.expand;

  return (
    <li className="relative">
      <div className="group relative rounded-xl border border-line bg-surface shadow-[var(--shadow-card)] transition-colors hover:border-accent/40 hover:bg-paper/30">
        {/* The overlay link makes the full row clickable without nesting buttons inside an anchor. */}
        <Link href={href} aria-label={label} className="absolute inset-0 z-10 rounded-xl" />
        <div
          className={cn(
            "relative flex items-center gap-3",
            depth > 0 ? "px-3 py-2" : "px-3 py-3",
          )}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls={panelId}
              aria-label={toggleLabel}
              title={toggleLabel}
              className="relative z-20 -me-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-accent"
            >
              <ChevronIcon
                className={cn(
                  "size-4 transition-transform",
                  open ? "rotate-0" : "-rotate-90",
                )}
              />
            </button>
          ) : null}

          <div className="min-w-0 flex-1">{summary}</div>
        </div>
      </div>

      {hasChildren && open ? (
        <ul
          id={panelId}
          className={cn(
            "relative ms-4 mt-2 flex flex-col gap-2 border-s border-accent/20 ps-4",
            "sm:ms-6 sm:ps-6",
            // Tree rails + horizontal elbows on each direct child, in RTL-aware logical units.
            "[&>li]:relative",
            "[&>li]:before:absolute [&>li]:before:top-6 [&>li]:before:-start-4 [&>li]:before:h-px [&>li]:before:w-4 [&>li]:before:bg-accent/20",
            "sm:[&>li]:before:-start-6 sm:[&>li]:before:w-6",
          )}
        >
          {children}
        </ul>
      ) : null}
    </li>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
