"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { formatIngredientAmount } from "@/lib/quantity";
import {
  addRecipeIngredientToShoppingListAction,
  type AddIngredientToShoppingListFormState,
} from "@/server/shopping-list/actions";

/** The subset of an ingredient the recipe page needs; serializable for the client boundary. */
export type RecipeIngredientRow = {
  id: string;
  name: string;
  quantity: string | null;
  unit: string | null;
  originalQuantityText: string | null;
  notes: string | null;
  isOptional: boolean;
  confidence: string | null;
};

const initialState: AddIngredientToShoppingListFormState = null;

/**
 * The recipe page's ingredient list, with a "add to shopping list" button next to each row.
 *
 * Adding uses the owner's current list (the most recently changed one). Only when the owner has
 * no list at all does a button open the "name the new list" popup; the popup's form creates the
 * list and adds the ingredient in the same server action. After the first list exists, the page
 * revalidates and the popup is no longer shown.
 */
export function RecipeIngredients({
  recipeId,
  ingredients,
  hasShoppingList,
  canAddToShoppingList,
}: {
  recipeId: string;
  ingredients: RecipeIngredientRow[];
  hasShoppingList: boolean;
  canAddToShoppingList: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    addRecipeIngredientToShoppingListAction,
    initialState,
  );
  const [manualIngredient, setManualIngredient] = useState<RecipeIngredientRow | null>(null);
  const [dismissedIngredientId, setDismissedIngredientId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const succeeded = state !== null && (state.status === "added" || state.status === "skipped");
  // A successful add means a list exists now, even before the revalidated page props arrive.
  const listAvailable = hasShoppingList || succeeded;

  // A list may have been deleted elsewhere: the action answers `needs-list-name` and the popup
  // opens for the ingredient that was clicked, so the user can create a list without a reload.
  const raceIngredient =
    state?.status === "needs-list-name" && state.ingredientId !== dismissedIngredientId
      ? (ingredients.find((item) => item.id === state.ingredientId) ?? null)
      : null;

  const activeIngredient = succeeded ? null : (manualIngredient ?? raceIngredient);

  // Sync the native dialog (focus trap/top layer) with whether an ingredient is being added.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (activeIngredient && !dialog.open) {
      dialog.showModal();
      nameRef.current?.focus();
    } else if (!activeIngredient && dialog.open) {
      dialog.close();
    }
  }, [activeIngredient]);

  function closeDialog(): void {
    if (activeIngredient) setDismissedIngredientId(activeIngredient.id);
    setManualIngredient(null);
  }

  return (
    <>
      <ul className="flex flex-col divide-y divide-line">
        {ingredients.map((ingredient) => {
          const amount = formatIngredientAmount(
            ingredient.quantity,
            ingredient.originalQuantityText,
            ingredient.unit,
          );

          return (
            <li key={ingredient.id} className="flex flex-wrap items-baseline gap-1.5 py-2 text-sm">
              {amount ? <span className="font-medium text-ink">{amount}</span> : null}
              <span className="text-ink">{ingredient.name}</span>
              {ingredient.isOptional ? (
                <span className="chip bg-paper text-muted">{he.common.optional}</span>
              ) : null}
              {ingredient.notes ? (
                <span className="text-xs text-muted">({ingredient.notes})</span>
              ) : null}
              {ingredient.confidence === "LOW" ? (
                <span className="chip bg-warning-soft text-warning">{he.confidence.LOW}</span>
              ) : null}

              {canAddToShoppingList ? (
                listAvailable ? (
                  <form
                    action={formAction}
                    className="ms-auto self-center"
                    onSubmit={() => setDismissedIngredientId(null)}
                  >
                    <input type="hidden" name="recipeId" value={recipeId} />
                    <input type="hidden" name="ingredientId" value={ingredient.id} />
                    <AddButton
                      disabled={pending}
                      ariaLabel={he.shoppingList.addIngredientAria(ingredient.name)}
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setManualIngredient(ingredient)}
                    aria-label={he.shoppingList.addIngredientAria(ingredient.name)}
                    title={he.shoppingList.addIngredientAria(ingredient.name)}
                    className={ADD_BUTTON_CLASS}
                  >
                    <CartPlusIcon className="size-4" />
                  </button>
                )
              ) : null}
            </li>
          );
        })}
      </ul>

      {state && state.status !== "needs-list-name" ? (
        <p
          role="status"
          className={cn(
            "rounded-xl px-3 py-2 text-sm",
            state.status === "error"
              ? "bg-danger-soft text-danger"
              : "bg-success-soft text-success",
          )}
        >
          {state.message}
          {state.status !== "error" && state.listId ? (
            <>
              {" "}
              <Link
                href={`/shopping-list/${state.listId}`}
                className="underline underline-offset-2"
              >
                {he.shoppingList.openList}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      <dialog
        ref={dialogRef}
        aria-labelledby="ingredient-shopping-list-title"
        onCancel={(event) => {
          event.preventDefault();
          closeDialog();
        }}
        onClose={() => setManualIngredient(null)}
        onClick={(event) => {
          if (event.target === dialogRef.current) closeDialog();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/40"
      >
        <form
          action={formAction}
          className="flex flex-col gap-3 p-5"
          onSubmit={() => setDismissedIngredientId(null)}
        >
          <input type="hidden" name="recipeId" value={recipeId} />
          <input type="hidden" name="ingredientId" value={activeIngredient?.id ?? ""} />

          <h2 id="ingredient-shopping-list-title" className="text-lg font-semibold text-ink">
            {he.shoppingList.createListPromptTitle}
          </h2>
          <p className="text-sm leading-relaxed text-muted">
            {he.shoppingList.createListPromptBody}
            {activeIngredient ? (
              <>
                {" "}
                <span className="font-medium text-ink">{activeIngredient.name}</span>
              </>
            ) : null}
          </p>

          <div>
            <label className="label" htmlFor="ingredient-shopping-list-name">
              {he.shoppingList.newListName}
            </label>
            <input
              ref={nameRef}
              id="ingredient-shopping-list-name"
              name="listName"
              className="field"
              placeholder={he.shoppingList.newListNamePlaceholder}
              maxLength={80}
              required
            />
          </div>

          {state?.status === "needs-list-name" ? (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
              {state.message}
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={closeDialog}
            >
              {he.shoppingList.cancel}
            </button>
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? he.shoppingList.newListCreating : he.shoppingList.createListPromptConfirm}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

const ADD_BUTTON_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent disabled:opacity-60";

function AddButton({ disabled, ariaLabel }: { disabled: boolean; ariaLabel: string }) {
  return (
    <button
      type="submit"
      disabled={disabled}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={ADD_BUTTON_CLASS}
    >
      <CartPlusIcon className="size-4" />
    </button>
  );
}

function CartPlusIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h7.8a1.5 1.5 0 0 0 1.5-1.2L20 8H6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.5" cy="20" r="1.2" />
      <circle cx="17" cy="20" r="1.2" />
      <path d="M13 11.5v4M11 13.5h4" strokeLinecap="round" />
    </svg>
  );
}
