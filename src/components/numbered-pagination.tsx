import Link from "next/link";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

type PageItem = number | "ellipsis";

/** First, last, and the current page ± 1, with ellipses where pages are skipped. */
function pageItems(page: number, pageCount: number): PageItem[] {
  const wanted = new Set<number>([1, pageCount, page - 1, page, page + 1]);
  const pages = [...wanted].filter((value) => value >= 1 && value <= pageCount).sort((a, b) => a - b);

  const items: PageItem[] = [];
  let previous = 0;
  for (const value of pages) {
    if (value - previous > 1) items.push("ellipsis");
    items.push(value);
    previous = value;
  }
  return items;
}

/**
 * Pager with page numbers and the total count. Page 1 is the newest page (same convention as
 * the rest of the app), and a stale/out-of-range page is clamped by the service before render.
 */
export function NumberedPagination({
  page,
  pageCount,
  buildHref,
  total,
}: {
  page: number;
  pageCount: number;
  buildHref: (page: number) => string;
  total?: number;
}) {
  const summary =
    total !== undefined
      ? `${he.pagination.pageOf(page, pageCount)} · ${he.pagination.totalItems(total)}`
      : he.pagination.pageOf(page, pageCount);

  if (pageCount <= 1) {
    return total !== undefined ? <p className="text-sm text-muted">{summary}</p> : null;
  }

  return (
    <nav
      aria-label={he.pagination.label}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <span className="text-sm text-muted">{summary}</span>

      <div className="flex flex-wrap items-center gap-1">
        {page > 1 ? (
          <Link href={buildHref(page - 1)} className="btn-ghost px-2">
            {he.pagination.newer}
          </Link>
        ) : (
          <span className="btn-ghost px-2 opacity-40">{he.pagination.newer}</span>
        )}

        {pageItems(page, pageCount).map((item, index) =>
          item === "ellipsis" ? (
            <span key={`ellipsis-${index}`} className="px-1 text-sm text-muted">
              …
            </span>
          ) : (
            <Link
              key={item}
              href={buildHref(item)}
              aria-current={item === page ? "page" : undefined}
              className={cn(
                "flex size-10 items-center justify-center rounded-xl text-sm font-medium tabular-nums transition-colors",
                item === page
                  ? "bg-accent text-on-accent"
                  : "border border-line bg-surface text-ink hover:bg-paper",
              )}
            >
              {item}
            </Link>
          ),
        )}

        {page < pageCount ? (
          <Link href={buildHref(page + 1)} className="btn-ghost px-2">
            {he.pagination.older}
          </Link>
        ) : (
          <span className="btn-ghost px-2 opacity-40">{he.pagination.older}</span>
        )}
      </div>
    </nav>
  );
}
