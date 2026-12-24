import Link from "next/link";

import { he } from "@/lib/i18n/he";

/** Previous/next pager. Page 1 is the newest page. */
export function Pagination({
  page,
  pageCount,
  buildHref,
}: {
  page: number;
  pageCount: number;
  buildHref: (page: number) => string;
}) {
  if (pageCount <= 1) return null;

  return (
    <nav
      aria-label={he.pagination.label}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <span className="text-sm text-muted">{he.pagination.pageOf(page, pageCount)}</span>
      <div className="flex flex-wrap items-center gap-2">
        {page > 1 ? (
          <Link href={buildHref(page - 1)} className="btn-secondary">
            {he.pagination.newer}
          </Link>
        ) : null}
        {page < pageCount ? (
          <Link href={buildHref(page + 1)} className="btn-secondary">
            {he.pagination.older}
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
