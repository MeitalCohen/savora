import type { Metadata } from "next";
import Link from "next/link";

import { ActivityList } from "@/components/admin/activity-list";
import { he } from "@/lib/i18n/he";
import { listActivity } from "@/server/activity/service";
import { getAdminStats } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.admin.title };

export default async function AdminOverviewPage() {
  await requireAdmin();

  const [stats, recent] = await Promise.all([
    getAdminStats(),
    listActivity({ page: 1, pageSize: 10 }),
  ]);

  const cards = [
    { label: he.admin.stats.totalUsers, value: stats.totalUsers },
    { label: he.admin.stats.activeUsers, value: stats.activeUsers },
    { label: he.admin.stats.adminUsers, value: stats.adminUsers },
    { label: he.admin.stats.totalRecipes, value: stats.totalRecipes },
    { label: he.admin.stats.totalImports, value: stats.totalImports },
    { label: he.admin.stats.openRequests, value: stats.openIssueReports },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.subtitle}</p>
      </header>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((card) => (
          <li key={card.label} className="card flex flex-col gap-1 p-4">
            <span className="text-xs text-muted">{card.label}</span>
            <span className="text-2xl font-semibold tabular-nums text-ink">{card.value}</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">{he.admin.overview.recentActivity}</h2>
        <div className="flex flex-wrap gap-1">
          <Link href="/admin/users" className="btn-ghost">
            {he.admin.overview.usersLink}
          </Link>
          <Link href="/admin/activity" className="btn-ghost">
            {he.admin.overview.allActivity}
          </Link>
          <Link href="/admin/requests" className="btn-ghost">
            {he.admin.overview.requestsLink}
          </Link>
        </div>
      </div>

      <ActivityList items={recent.items} emptyTitle={he.admin.overview.noActivity} />
    </div>
  );
}
