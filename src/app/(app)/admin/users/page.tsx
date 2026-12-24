import type { Metadata } from "next";
import Link from "next/link";

import { formatDate, formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { listAdminUsers } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.admin.users.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();

  const params = await searchParams;
  const updated = typeof params.updated === "string" ? params.updated : null;
  const users = await listAdminUsers();

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.users.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.users.subtitle}</p>
      </header>

      {updated === "deleted" ? (
        <p role="status" className="chip w-fit bg-success-soft text-success">
          {he.admin.users.deletedNotice}
        </p>
      ) : null}

      <ul className="flex flex-col gap-3">
        {users.map((user) => (
          <li key={user.id} className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/users/${user.id}`}
                  className="font-medium text-ink underline-offset-2 hover:text-accent hover:underline"
                >
                  {user.displayName}
                </Link>
                <span className="text-sm text-muted">@{user.username}</span>
                <span className="text-sm text-muted" dir="ltr">
                  {user.email}
                </span>
                {user.isAdmin ? (
                  <span className="chip bg-accent-soft text-accent">
                    {he.admin.users.adminBadge}
                  </span>
                ) : null}
                {user.disabledAt ? (
                  <span className="chip bg-danger-soft text-danger">
                    {he.admin.users.disabledBadge}
                  </span>
                ) : null}
              </div>

              <p className="mt-1 text-xs text-muted">
                {he.admin.users.joined(formatDate(user.createdAt))}
                <span aria-hidden="true"> · </span>
                {he.admin.users.counts.recipes(user.recipeCount)}
                <span aria-hidden="true"> · </span>
                {he.admin.users.counts.imports(user.importCount)}
                <span aria-hidden="true"> · </span>
                {he.admin.users.counts.shoppingLists(user.shoppingListCount)}
                <span aria-hidden="true"> · </span>
                {he.admin.users.counts.botChats(user.botChatCount)}
              </p>

              <p className="mt-1 text-xs text-muted">
                {user.lastActivityAt
                  ? he.admin.users.lastActivity(formatDateTime(user.lastActivityAt))
                  : he.admin.users.noActivity}
              </p>
            </div>

            <Link href={`/admin/users/${user.id}`} className="btn-secondary">
              {he.admin.users.manage}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
