import Link from "next/link";

import { he } from "@/lib/i18n/he";
import { purgeOldActivity } from "@/server/activity/service";
import { requireAdmin } from "@/server/auth/current-user";
import { countOpenIssueReports } from "@/server/contact/service";

/** Admin gate for every page under /admin, plus the shared sub-navigation. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  // Opportunistic sweep, so the retention window is enforced even with the worker off.
  await purgeOldActivity();
  const openRequests = await countOpenIssueReports();

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label={he.admin.nav.aria} className="flex flex-wrap items-center gap-1">
        <Link href="/admin" className="btn-ghost">
          {he.admin.nav.overview}
        </Link>
        <Link href="/admin/users" className="btn-ghost">
          {he.admin.nav.users}
        </Link>
        <Link href="/admin/invites" className="btn-ghost">
          {he.admin.nav.invites}
        </Link>
        <Link href="/admin/activity" className="btn-ghost">
          {he.admin.nav.activity}
        </Link>
        <Link href="/admin/requests" className="btn-ghost">
          {he.admin.nav.requests}
          {openRequests > 0 ? (
            <span className="chip bg-accent-soft px-2 text-xs tabular-nums text-accent">
              {openRequests}
            </span>
          ) : null}
        </Link>
        <Link href="/admin/ai-usage" className="btn-ghost">
          {he.admin.nav.aiUsage}
        </Link>
      </nav>

      {children}
    </div>
  );
}
