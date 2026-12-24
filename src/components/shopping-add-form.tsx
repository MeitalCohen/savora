"use client";

import { useActionState, useEffect, useRef } from "react";

import { he } from "@/lib/i18n/he";
import {
  addShoppingListItemAction,
  type ShoppingListFormState,
} from "@/server/shopping-list/actions";
import type { ShoppingListRecipeOption } from "@/server/shopping-list/service";

const initialState: ShoppingListFormState = null;

/**
 * Manual item entry.
 *
 * The item can be attributed to one of the owner's recipes (the recipe name is then shown next to
 * it, like exported ingredients) or left as a general item.
 */
export function ShoppingAddForm({
  listId,
  recipes,
}: {
  listId: string;
  recipes: ShoppingListRecipeOption[];
}) {
  const [state, formAction, pending] = useActionState(addShoppingListItemAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const justAdded = state?.message === he.shoppingList.itemAdded;
  const hasError = Boolean(state && !justAdded);

  // Clearing the DOM form is an external-system effect; the success flag is derived from state.
  useEffect(() => {
    if (justAdded) formRef.current?.reset();
  }, [justAdded]);

  return (
    <form ref={formRef} action={formAction} className="card flex flex-col gap-3 p-4">
      <input type="hidden" name="listId" value={listId} />

      <div>
        <h2 className="section-title">{he.shoppingList.addItemTitle}</h2>
        <p className="hint">{he.shoppingList.addItemHint}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <label className="label" htmlFor="shopping-item-name">
            {he.shoppingList.itemName}
          </label>
          <input
            id="shopping-item-name"
            name="name"
            className="field"
            placeholder={he.shoppingList.itemNamePlaceholder}
            maxLength={200}
            required
          />
        </div>

        <div>
          <label className="label" htmlFor="shopping-item-quantity">
            {he.shoppingList.itemQuantity}
          </label>
          <input
            id="shopping-item-quantity"
            name="quantity"
            className="field"
            placeholder={he.fields.quantityPlaceholder}
            maxLength={50}
          />
        </div>

        <div>
          <label className="label" htmlFor="shopping-item-unit">
            {he.shoppingList.itemUnit}
          </label>
          <input
            id="shopping-item-unit"
            name="unit"
            className="field"
            placeholder={he.fields.unitPlaceholder}
            maxLength={50}
          />
        </div>
      </div>

      <div>
        <label className="label" htmlFor="shopping-item-recipe">
          {he.shoppingList.itemRecipe}
        </label>
        <select
          id="shopping-item-recipe"
          name="recipeId"
          className="field"
          defaultValue=""
        >
          <option value="">{he.shoppingList.itemRecipeNone}</option>
          {recipes.map((recipe) => (
            <option key={recipe.id} value={recipe.id}>
              {recipe.title}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.shoppingList.adding : he.shoppingList.addItem}
        </button>
        {justAdded ? (
          <span role="status" className="chip bg-success-soft text-success">
            {he.shoppingList.itemAdded}
          </span>
        ) : null}
        {hasError ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {state?.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
