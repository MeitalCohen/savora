import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfirmActionButton, TrashIcon } from "@/components/confirm-action-button";
import { ShoppingAddForm } from "@/components/shopping-add-form";
import { ShoppingItemCheckbox } from "@/components/shopping-item-checkbox";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { formatIngredientAmount } from "@/lib/quantity";
import { getCurrentUser, requireUser } from "@/server/auth/current-user";
import {
  clearCheckedShoppingListItemsAction,
  clearShoppingListAction,
  deleteShoppingListAction,
  removeShoppingListItemAction,
  renameShoppingListAction,
} from "@/server/shopping-list/actions";
import {
  getShoppingList,
  listShoppingListRecipeOptions,
  type ShoppingListItemDto,
} from "@/server/shopping-list/service";

type PageProps = { params: Promise<{ id: string }> };
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  // Metadata runs alongside the page render, so it must not throw a redirect of its own.
  const user = await getCurrentUser();
  if (!user) return { title: he.shoppingList.title };

  const list = await getShoppingList(user.id, id);
  return { title: list?.name ?? he.shoppingList.title };
}

export default async function ShoppingListPage({
  params,
  searchParams,
}: PageProps & { searchParams: SearchParams }) {
  const user = await requireUser();
  const { id } = await params;

  const list = await getShoppingList(user.id, id);
  if (!list) notFound();

  const [recipeOptions, query] = await Promise.all([
    listShoppingListRecipeOptions(user.id),
    searchParams,
  ]);

  const added = toCount(query.added);
  const skipped = toCount(query.skipped);
  const recipes = toCount(query.recipes);
  const showSummary = added !== null || skipped !== null;
  const rename = first(query.rename);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/shopping-list"
            className="text-sm text-muted underline underline-offset-2 hover:text-accent"
          >
            {he.shoppingList.backToLists}
          </Link>

          <ConfirmActionButton
            action={deleteShoppingListAction}
            id={list.id}
            ariaLabel={`${he.shoppingList.deleteList}: ${list.name}`}
            trigger={
              <span className="flex items-center gap-1.5">
                <TrashIcon className="size-4" />
                {he.shoppingList.deleteList}
              </span>
            }
            triggerClassName="btn-danger"
            dialogTitle={he.shoppingList.deleteListTitle}
            dialogBody={he.shoppingList.deleteListBody(list.name)}
            confirmLabel={he.shoppingList.deleteListConfirm}
            cancelLabel={he.shoppingList.cancel}
          />
        </div>

        <div>
          <h1 className="text-2xl font-semibold text-ink">{list.name}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{he.shoppingList.subtitle}</p>
          <p className="mt-1 text-xs text-muted">
            {he.shoppingList.createdOn(formatDate(list.createdAt))}
          </p>
        </div>

        <details className="rounded-xl border border-line bg-surface px-3 py-2">
          <summary className="cursor-pointer text-sm text-muted">
            {he.shoppingList.renameTitle}
          </summary>
          <form
            action={renameShoppingListAction}
            className="mt-2 flex flex-wrap items-end gap-2"
          >
            <input type="hidden" name="listId" value={list.id} />
            <div className="min-w-48 flex-1">
              <label className="label" htmlFor="list-name">
                {he.shoppingList.newListName}
              </label>
              <input
                id="list-name"
                name="name"
                className="field"
                defaultValue={list.name}
                maxLength={80}
                required
              />
            </div>
            <button type="submit" className="btn-secondary">
              {he.shoppingList.renameSave}
            </button>
          </form>
        </details>
      </header>

      {rename === "ok" ? (
        <Notice tone="success" message={he.shoppingList.renameSaved} />
      ) : null}
      {rename === "invalid" ? (
        <Notice tone="danger" message={he.shoppingList.renameInvalid} />
      ) : null}

      {showSummary ? (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success"
        >
          {added !== null && added > 0 ? (
            <p className="font-medium">{he.shoppingList.addedNotice(added, recipes ?? 0)}</p>
          ) : null}
          {skipped !== null && skipped > 0 ? (
            <p className={cn(added !== null && added > 0 ? "mt-0.5 text-xs" : "font-medium")}>
              {he.shoppingList.skippedNotice(skipped)}
            </p>
          ) : null}
          {added === 0 && (skipped === null || skipped === 0) ? (
            <p className="font-medium">{he.shoppingList.nothingAddedNotice}</p>
          ) : null}
        </div>
      ) : null}

      <ShoppingAddForm listId={list.id} recipes={recipeOptions} />

      {list.groups.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">{he.shoppingList.emptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{he.shoppingList.emptyBody}</p>
          <Link href="/" className="btn-primary mt-2">
            {he.shoppingList.emptyAction}
          </Link>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-ink">
              {he.shoppingList.summary(list.remainingCount, list.totalCount)}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              {list.checkedCount > 0 ? (
                <form action={clearCheckedShoppingListItemsAction}>
                  <input type="hidden" name="listId" value={list.id} />
                  <button type="submit" className="btn-secondary">
                    {he.shoppingList.clearChecked(list.checkedCount)}
                  </button>
                </form>
              ) : null}

              <ConfirmActionButton
                action={clearShoppingListAction}
                id={list.id}
                extraFields={{ listId: list.id }}
                ariaLabel={he.shoppingList.clearAll}
                trigger={
                  <span className="flex items-center gap-1.5">
                    <TrashIcon className="size-4" />
                    {he.shoppingList.clearAll}
                  </span>
                }
                triggerClassName="btn-danger"
                dialogTitle={he.shoppingList.clearAllTitle}
                dialogBody={he.shoppingList.clearAllBody}
                confirmLabel={he.shoppingList.clearAllConfirm}
                cancelLabel={he.shoppingList.cancel}
              />
            </div>
          </div>

          <div className="flex flex-col gap-4">
            {list.groups.map((group) => (
              <section key={group.key} className="card flex flex-col gap-2 p-4">
                <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                  <h2 className="text-base font-semibold text-ink">
                    {group.recipeId ? (
                      <Link
                        href={`/recipes/${group.recipeId}`}
                        className="underline underline-offset-2 hover:text-accent"
                      >
                        {group.recipeTitle}
                      </Link>
                    ) : (
                      (group.recipeTitle ?? he.shoppingList.generalGroup)
                    )}
                  </h2>
                  <span className="text-xs text-muted">
                    {he.shoppingList.groupRemaining(group.remainingCount, group.totalCount)}
                  </span>
                </header>

                <ul className="flex flex-col divide-y divide-line">
                  {group.items.map((item) => (
                    <ShoppingListItemRow key={item.id} item={item} listId={list.id} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ShoppingListItemRow({
  item,
  listId,
}: {
  item: ShoppingListItemDto;
  listId: string;
}) {
  const amount = formatIngredientAmount(
    item.quantity,
    item.originalQuantityText,
    item.unit,
  );

  // Every ingredient names the recipe it is needed for — the group header repeats on purpose,
  // because it is the one piece of context that must survive a long scroll.
  const recipeLabel = item.recipeTitle ?? he.shoppingList.generalItem;

  return (
    <li className={cn("flex items-start gap-3 py-2.5", item.isChecked && "opacity-70")}>
      <div className="pt-0.5">
        <ShoppingItemCheckbox
          itemId={item.id}
          itemName={item.name}
          recipeTitle={item.recipeTitle}
          isChecked={item.isChecked}
        />
      </div>

      <div className="min-w-0 flex-1">
        <p className={cn("text-sm text-ink", item.isChecked && "text-muted line-through")}>
          {amount ? <span className="font-medium">{amount} </span> : null}
          <span>{item.name}</span>
          {item.isOptional ? (
            <span className="chip ms-1 bg-paper text-muted">{he.common.optional}</span>
          ) : null}
        </p>

        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="chip bg-paper text-muted">{recipeLabel}</span>
          {item.notes ? <span>({item.notes})</span> : null}
        </div>
      </div>

      <form action={removeShoppingListItemAction}>
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="listId" value={listId} />
        <button
          type="submit"
          aria-label={he.shoppingList.removeItem(item.name)}
          title={he.shoppingList.removeItem(item.name)}
          className="flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger"
        >
          <TrashIcon className="size-4" />
        </button>
      </form>
    </li>
  );
}

function Notice({ tone, message }: { tone: "success" | "danger"; message: string }) {
  return (
    <p
      role="status"
      className={cn(
        "rounded-xl px-4 py-3 text-sm",
        tone === "success"
          ? "border border-success/30 bg-success-soft text-success"
          : "border border-danger/30 bg-danger-soft text-danger",
      )}
    >
      {message}
    </p>
  );
}

/** Tolerant parsing: a hand-edited ?added= URL must not break the page. */
function toCount(value: string | string[] | undefined): number | null {
  const raw = first(value);
  if (raw === undefined || raw.trim() === "") return null;

  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
