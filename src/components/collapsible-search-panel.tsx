"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { searchPanelCookieName, type SearchPanelId } from "@/lib/search-panel";

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const PANEL_CHANGE_EVENT = "savora:search-panel-change";

function readCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const entry = part.trim();
    if (entry.startsWith(prefix)) return entry.slice(prefix.length);
  }
  return undefined;
}

function readPanelOpen(cookieName: string, fallback: boolean): boolean {
  const stored = readCookie(cookieName);
  if (stored === "collapsed") return false;
  if (stored === "open") return true;
  return fallback;
}

function subscribeToPanelChange(onChange: () => void): () => void {
  window.addEventListener(PANEL_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(PANEL_CHANGE_EVENT, onChange);
}

/**
 * Collapsible search/filter panel shared by every screen that has one.
 *
 * The body stays mounted (only hidden) so a minimized panel keeps the user's typed query and
 * selected filters when it is expanded again. The collapsed state is remembered per screen in
 * a cookie: server pages pass `defaultOpen` from that cookie so there is no open-then-collapse
 * flash on load, while the prerendered offline shell syncs it after hydration.
 */
export function CollapsibleSearchPanel({
  id,
  title,
  defaultOpen = true,
  active = false,
  showTitle = true,
  children,
}: {
  id: SearchPanelId;
  title: string;
  defaultOpen?: boolean;
  /** Shows a small "filter active" chip so a minimized panel still reveals active filters. */
  active?: boolean;
  /** `false` renders only the toggle icon on the side — the title stays as the accessible name. */
  showTitle?: boolean;
  children: ReactNode;
}) {
  const panelId = useId();
  const cookieName = searchPanelCookieName(id);
  // The cookie is the source of truth, read as an external store. Server pages pass the
  // matching `defaultOpen`; the prerendered offline shell resolves the cookie after hydration.
  const open = useSyncExternalStore(
    subscribeToPanelChange,
    () => readPanelOpen(cookieName, defaultOpen),
    () => defaultOpen,
  );

  function toggle() {
    const next = !open;
    document.cookie = `${cookieName}=${next ? "open" : "collapsed"}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; samesite=lax`;
    window.dispatchEvent(new Event(PANEL_CHANGE_EVENT));
  }

  const actionLabel = open ? he.common.collapse : he.common.expand;

  const toggleButton = (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={panelId}
      aria-label={`${actionLabel} ${title}`}
      title={`${actionLabel} ${title}`}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg text-start text-sm font-medium text-ink transition-colors hover:text-accent",
        showTitle ? "min-h-11 w-full" : "size-9 shrink-0 justify-center",
      )}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className={cn(
          "size-4 shrink-0 text-muted transition-transform",
          open ? "rotate-0" : "-rotate-90",
        )}
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
      {showTitle ? <span className="truncate">{title}</span> : null}
      {active ? (
        <span className="chip shrink-0 bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
          {he.common.filterActive}
        </span>
      ) : null}
    </button>
  );

  if (showTitle) {
    return (
      <section className="card overflow-hidden">
        <div className="flex items-center px-4 py-2">{toggleButton}</div>
        <div id={panelId} hidden={!open}>
          {children}
        </div>
      </section>
    );
  }

  // Icon-only layout: no title row at all, the chevron lives on the side of the panel content.
  return (
    <section className="card overflow-hidden">
      <div className="flex items-start">
        <div
          id={panelId}
          hidden={!open}
          className="min-w-0 flex-1 [&>*]:border-t-0"
        >
          {children}
        </div>
        <div className="flex shrink-0 items-start p-1.5">{toggleButton}</div>
      </div>
    </section>
  );
}
