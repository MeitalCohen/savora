import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { ActivityList } from "@/components/admin/activity-list";
import { CollapsibleSearchPanel } from "@/components/collapsible-search-panel";
import { Pagination } from "@/components/pagination";
import { endOfZonedDay, startOfZonedDay } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { isSearchPanelCollapsed, searchPanelCookieName } from "@/lib/search-panel";
import { listActivity } from "@/server/activity/service";
import {
  ACTIVITY_ACTIONS,
  ACTIVITY_PAGE_SIZE,
  parseActivityQuery,
} from "@/server/admin/schema";
import { listAdminUsers } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.admin.activity.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminActivityPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const query = parseActivityQuery(await searchParams);

  const hasFilters =
    Boolean(query.userId) ||
    query.action !== "all" ||
    Boolean(query.from) ||
    Boolean(query.to);
  const searchPanelOpen = !isSearchPanelCollapsed(
    (await cookies()).get(searchPanelCookieName("admin-activity"))?.value,
  );

  const [activity, users] = await Promise.all([
    listActivity({
      userId: query.userId || null,
      action: query.action,
      from: startOfZonedDay(query.from),
      to: endOfZonedDay(query.to),
      page: query.page,
      pageSize: ACTIVITY_PAGE_SIZE,
    }),
    listAdminUsers(),
  ]);

  function buildHref(page: number): string {
    const params = new URLSearchParams();
    if (query.userId) params.set("userId", query.userId);
    if (query.action !== "all") params.set("action", query.action);
    if (query.from) params.set("from", query.from);
    if (query.to) params.set("to", query.to);
    if (page > 1) params.set("page", String(page));

    const search = params.toString();
    return search ? `/admin/activity?${search}` : "/admin/activity";
  }

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.activity.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.activity.subtitle}</p>
      </header>

      {/* Keyed by the active query: uncontrolled inputs must remount on navigation. */}
      <CollapsibleSearchPanel
        id="admin-activity"
        title={he.admin.activity.filters.title}
        defaultOpen={searchPanelOpen}
        active={hasFilters}
      >
        <form
          key={`${query.userId}|${query.action}|${query.from}|${query.to}`}
          method="get"
          className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:flex-wrap sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <label className="label" htmlFor="userId">
              {he.admin.activity.filters.user}
            </label>
            <select id="userId" name="userId" className="field" defaultValue={query.userId}>
              <option value="">{he.admin.activity.filters.allUsers}</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.displayName} (@{user.username})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="action">
              {he.admin.activity.filters.action}
            </label>
            <select id="action" name="action" className="field" defaultValue={query.action}>
              <option value="all">{he.admin.activity.filters.allActions}</option>
              {ACTIVITY_ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {he.admin.activity.action[action]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="from">
              {he.admin.activity.filters.from}
            </label>
            <input id="from" name="from" type="date" className="field" defaultValue={query.from} />
          </div>

          <div>
            <label className="label" htmlFor="to">
              {he.admin.activity.filters.to}
            </label>
            <input id="to" name="to" type="date" className="field" defaultValue={query.to} />
          </div>

          <div className="flex items-center gap-2">
            <button type="submit" className="btn-primary">
              {he.admin.activity.filters.apply}
            </button>
            <Link href="/admin/activity" className="btn-ghost">
              {he.admin.activity.filters.clear}
            </Link>
          </div>
        </form>
      </CollapsibleSearchPanel>

      <ActivityList
        items={activity.items}
        emptyTitle={he.admin.activity.empty}
        emptyBody={he.admin.activity.emptyHint}
      />

      <Pagination page={activity.page} pageCount={activity.pageCount} buildHref={buildHref} />
    </div>
  );
}
