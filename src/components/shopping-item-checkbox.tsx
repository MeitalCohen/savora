"use client";

import { useOptimistic, useTransition } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { toggleShoppingListItemAction } from "@/server/shopping-list/actions";

/**
 * Bought / not-bought toggle.
 *
 * The box flips instantly (`useOptimistic`) while the Server Action and revalidation follow, so a
 * long list never feels like it is reloading on every tick.
 */
export function ShoppingItemCheckbox({
  itemId,
  itemName,
  recipeTitle,
  isChecked,
}: {
  itemId: string;
  itemName: string;
  /** Included in the accessible name: several recipes can need an ingredient with the same name. */
  recipeTitle: string | null;
  isChecked: boolean;
}) {
  const [optimisticChecked, setOptimisticChecked] = useOptimistic(isChecked);
  const [, startTransition] = useTransition();

  function toggle(next: boolean) {
    startTransition(async () => {
      setOptimisticChecked(next);

      const formData = new FormData();
      formData.set("id", itemId);
      formData.set("next", next ? "1" : "0");
      await toggleShoppingListItemAction(formData);
    });
  }

  return (
    <label
      className={cn(
        "flex size-6 cursor-pointer items-center justify-center rounded-md border transition-colors",
        optimisticChecked
          ? "border-success bg-success text-on-success"
          : "border-line bg-surface text-transparent hover:border-accent",
      )}
    >
      <input
        type="checkbox"
        checked={optimisticChecked}
        onChange={(event) => toggle(event.currentTarget.checked)}
        aria-label={
          optimisticChecked
            ? he.shoppingList.unmarkBought(itemName, recipeTitle)
            : he.shoppingList.markBought(itemName, recipeTitle)
        }
        className="sr-only"
      />
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        aria-hidden="true"
        className="size-4"
      >
        <path d="m5 12.5 4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}
