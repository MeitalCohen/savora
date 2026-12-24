"use client";

import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import {
  createShoppingListAction,
  type ShoppingListFormState,
} from "@/server/shopping-list/actions";

const initialState: ShoppingListFormState = null;

/** Creates an empty named list and opens it. */
export function NewShoppingListForm() {
  const [state, formAction, pending] = useActionState(createShoppingListAction, initialState);

  return (
    <form action={formAction} className="card flex flex-col gap-3 p-4">
      <div>
        <h2 className="section-title">{he.shoppingList.newListTitle}</h2>
        <p className="hint">{he.shoppingList.newListHint}</p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <label className="label" htmlFor="new-list-name">
            {he.shoppingList.newListName}
          </label>
          <input
            id="new-list-name"
            name="name"
            className="field"
            placeholder={he.shoppingList.newListNamePlaceholder}
            maxLength={80}
            required
          />
        </div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.shoppingList.newListCreating : he.shoppingList.newListSubmit}
        </button>
      </div>

      {state?.message ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
