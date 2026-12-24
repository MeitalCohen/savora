"use client";

import { useState } from "react";

import { he } from "@/lib/i18n/he";
import type { ShoppingListSummaryDto } from "@/server/shopping-list/service";

/** Target-list radios for the add-from-library page; the new-list name only shows for "new". */
export function ShoppingListTargetFields({ lists }: { lists: ShoppingListSummaryDto[] }) {
  const [target, setTarget] = useState("new");

  return (
    <>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="sr-only">{he.shoppingList.targetLabel}</legend>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper p-3 text-sm transition-colors has-checked:border-accent has-checked:bg-accent-soft/50">
          <input
            type="radio"
            name="listId"
            value="new"
            checked={target === "new"}
            onChange={() => setTarget("new")}
            className="mt-0.5 size-4 accent-accent"
          />
          <span className="min-w-0">
            <span className="block font-medium text-ink">{he.shoppingList.targetNew}</span>
            <span className="mt-0.5 block text-xs text-muted">
              {he.shoppingList.addPageNewListOptionHint}
            </span>
          </span>
        </label>

        {lists.map((list) => (
          <label
            key={list.id}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper p-3 text-sm transition-colors has-checked:border-accent has-checked:bg-accent-soft/50"
          >
            <input
              type="radio"
              name="listId"
              value={list.id}
              checked={target === list.id}
              onChange={() => setTarget(list.id)}
              className="mt-0.5 size-4 accent-accent"
            />
            <span className="min-w-0">
              <span className="block font-medium text-ink">{list.name}</span>
              <span className="mt-0.5 block text-xs text-muted">
                {list.totalCount === 0
                  ? he.shoppingList.listEmpty
                  : he.shoppingList.summary(list.remainingCount, list.totalCount)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      {target === "new" ? (
        <div>
          <label className="label" htmlFor="add-list-name">
            {he.shoppingList.addPageNewListName}
          </label>
          <input
            id="add-list-name"
            name="listName"
            className="field"
            placeholder={he.shoppingList.newListNamePlaceholder}
            maxLength={80}
          />
          <p className="hint">{he.shoppingList.addPageNewListHint}</p>
        </div>
      ) : null}
    </>
  );
}
