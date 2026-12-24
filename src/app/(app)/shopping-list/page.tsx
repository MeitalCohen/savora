import type { Metadata } from "next";
import Link from "next/link";

import { ConfirmActionButton, TrashIcon } from "@/components/confirm-action-button";
import { NewShoppingListForm } from "@/components/new-shopping-list-form";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import { deleteShoppingListAction } from "@/server/shopping-list/actions";
import { listShoppingLists } from "@/server/shopping-list/service";

export const metadata: Metadata = { title: he.shoppingList.listsTitle };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ShoppingListsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const [lists, query] = await Promise.all([listShoppingLists(user.id), searchParams]);

  const error = first(query.error);
  const emptyExport = first(query.empty) === "1";

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.shoppingList.listsTitle}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{he.shoppingList.listsSubtitle}</p>
          <p className="mt-1 text-xs text-muted">{he.shoppingList.listsCount(lists.length)}</p>
        </div>
        <Link href="/" className="btn-ghost">
          {he.recipe.backToLibrary}
        </Link>
      </header>

      {error === "missing" ? (
        <p
          role="status"
          className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger"
        >
          {he.shoppingList.missingListNotice}
        </p>
      ) : null}

      {emptyExport ? (
        <p
          role="status"
          className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning"
        >
          {he.shoppingList.emptyExportNotice}
        </p>
      ) : null}

      <NewShoppingListForm />

      {lists.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">{he.shoppingList.listsEmptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{he.shoppingList.listsEmptyBody}</p>
          <Link href="/" className="btn-primary mt-2">
            {he.shoppingList.listsEmptyAction}
          </Link>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {lists.map((list) => (
            <li key={list.id} className="card flex flex-col gap-3 p-4">
              <div className="flex items-start gap-2">
                <Link href={`/shopping-list/${list.id}`} className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold leading-snug text-ink underline-offset-2 hover:text-accent hover:underline">
                    {list.name}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    {list.totalCount === 0
                      ? he.shoppingList.listEmpty
                      : he.shoppingList.summary(list.remainingCount, list.totalCount)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {he.shoppingList.createdOn(formatDate(list.createdAt))}
                  </p>
                </Link>

                <ConfirmActionButton
                  action={deleteShoppingListAction}
                  id={list.id}
                  ariaLabel={`${he.shoppingList.deleteList}: ${list.name}`}
                  trigger={<TrashIcon className="size-5" />}
                  triggerClassName="flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger"
                  dialogTitle={he.shoppingList.deleteListTitle}
                  dialogBody={he.shoppingList.deleteListBody(list.name)}
                  confirmLabel={he.shoppingList.deleteListConfirm}
                  cancelLabel={he.shoppingList.cancel}
                />
              </div>

              <Link href={`/shopping-list/${list.id}`} className="btn-secondary">
                {he.shoppingList.openList}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
