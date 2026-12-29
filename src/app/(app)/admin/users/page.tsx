import type { Metadata } from "next";
import Link from "next/link";

import { ConfirmActionButton, TrashIcon } from "@/components/confirm-action-button";
import { NumberedPagination } from "@/components/numbered-pagination";
import { formatDate, formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { deleteUserAction } from "@/server/admin/actions";
import { ADMIN_USERS_PAGE_SIZE, parsePageParam } from "@/server/admin/schema";
import { listAdminUsersPage } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.admin.users.title };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminUsersPage({ searchParams }: { searchParams: SearchParams }) {
  const admin = await requireAdmin();

  const params = await searchParams;
  const updated = typeof params.updated === "string" ? params.updated : null;
  const usersPage = await listAdminUsersPage({
    page: parsePageParam(params),
    pageSize: ADMIN_USERS_PAGE_SIZE,
  });

  function buildHref(page: number): string {
    return page <= 1 ? "/admin/users" : `/admin/users?page=${page}`;
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.admin.users.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.users.subtitle}</p>
        </div>
        <span className="chip bg-accent-soft text-accent">
          {he.admin.users.total(usersPage.total)}
        </span>
      </header>

      {updated === "deleted" ? (
        <p role="status" className="chip w-fit bg-success-soft text-success">
          {he.admin.users.deletedNotice}
        </p>
      ) : null}

      {usersPage.items.length === 0 ? (
        <div className="card px-6 py-10 text-center text-sm text-muted">
          {he.admin.users.empty}
        </div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-line bg-paper/60 text-xs text-muted">
              <tr>
                <th className="px-3 py-2.5 text-start font-medium">
                  {he.admin.users.table.user}
                </th>
                <th className="px-3 py-2.5 text-start font-medium">
                  {he.admin.users.table.status}
                </th>
                <th className="px-3 py-2.5 text-start font-medium">
                  {he.admin.users.table.joined}
                </th>
                <th className="px-3 py-2.5 text-start font-medium">
                  {he.admin.users.table.content}
                </th>
                <th className="px-3 py-2.5 text-start font-medium">
                  {he.admin.users.table.lastActivity}
                </th>
                <th className="px-3 py-2.5 text-end font-medium">
                  {he.admin.users.table.actions}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {usersPage.items.map((user) => (
                <tr key={user.id} className="transition-colors hover:bg-paper/50">
                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-col gap-0.5">
                      <Link
                        href={`/admin/users/${user.id}`}
                        className="font-medium text-ink underline underline-offset-2 hover:text-accent"
                      >
                        {user.displayName}
                      </Link>
                      <span className="text-xs text-muted">@{user.username}</span>
                      <span className="text-xs text-muted" dir="ltr">
                        {user.email}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-wrap gap-1">
                      {user.isAdmin ? (
                        <span className="chip bg-accent-soft text-accent">
                          {he.admin.users.adminBadge}
                        </span>
                      ) : null}
                      {user.disabledAt ? (
                        <span className="chip bg-danger-soft text-danger">
                          {he.admin.users.disabledBadge}
                        </span>
                      ) : (
                        <span className="chip bg-success-soft text-success">
                          {he.admin.users.statusActive}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-muted">
                    {formatDate(user.createdAt)}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div className="flex max-w-[16rem] flex-wrap gap-1 text-xs">
                      <span className="chip bg-warning-soft text-warning">
                        {he.admin.users.counts.recipes(user.recipeCount)}
                      </span>
                      <span className="chip bg-cat-blue-soft text-cat-blue">
                        {he.admin.users.counts.imports(user.importCount)}
                      </span>
                      <span className="chip bg-success-soft text-success">
                        {he.admin.users.counts.shoppingLists(user.shoppingListCount)}
                      </span>
                      <span className="chip bg-paper text-muted">
                        {he.admin.users.counts.botChats(user.botChatCount)}
                      </span>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-muted">
                    {user.lastActivityAt
                      ? formatDateTime(user.lastActivityAt)
                      : he.admin.users.noActivity}
                  </td>
                  <td className="px-3 py-3 align-top text-end">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Link href={`/admin/users/${user.id}`} className="btn-secondary px-3">
                        {he.admin.users.manage}
                      </Link>
                      {user.id !== admin.id ? (
                        <ConfirmActionButton
                          action={deleteUserAction}
                          id={user.id}
                          ariaLabel={`${he.admin.users.delete}: ${user.username}`}
                          trigger={
                            <span className="flex items-center gap-1.5">
                              <TrashIcon className="size-4" />
                              {he.admin.users.delete}
                            </span>
                          }
                          triggerClassName="btn-danger px-3"
                          dialogTitle={he.admin.users.deleteTitle}
                          dialogBody={he.admin.users.deleteBody(user.username)}
                          confirmLabel={he.admin.users.deleteConfirm}
                          cancelLabel={he.common.cancel}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <NumberedPagination
        page={usersPage.page}
        pageCount={usersPage.pageCount}
        total={usersPage.total}
        buildHref={buildHref}
      />
    </div>
  );
}
