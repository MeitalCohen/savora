"use client";

import { useOptimistic } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { requestOfflineSync } from "@/lib/offline/client";
import { toggleFavoriteAction } from "@/server/recipes/actions";

/**
 * Heart toggle for a recipe.
 *
 * The heart flips instantly (`useOptimistic`) and the server action + revalidation follow, so
 * favoriting a recipe never feels like a page reload. Works without JS too: it is a plain form
 * with the target state in a hidden field.
 */
export function FavoriteButton({
  recipeId,
  isFavorite,
  className,
  buttonClassName,
}: {
  recipeId: string;
  isFavorite: boolean;
  className?: string;
  /** Extra classes for the round button, e.g. to place it over a card photo. */
  buttonClassName?: string;
}) {
  const [optimisticFavorite, setOptimisticFavorite] = useOptimistic(isFavorite);

  return (
    <form
      action={async (formData: FormData) => {
        setOptimisticFavorite(!optimisticFavorite);
        await toggleFavoriteAction(formData);
        requestOfflineSync();
      }}
      className={className}
    >
      <input type="hidden" name="id" value={recipeId} />
      <input type="hidden" name="next" value={optimisticFavorite ? "0" : "1"} />
      <button
        type="submit"
        aria-pressed={optimisticFavorite}
        aria-label={optimisticFavorite ? he.favorite.remove : he.favorite.add}
        title={optimisticFavorite ? he.favorite.remove : he.favorite.add}
        className={cn(
          "flex size-10 items-center justify-center rounded-full transition-colors",
          optimisticFavorite
            ? "text-danger hover:bg-danger-soft"
            : "text-muted hover:bg-danger-soft hover:text-danger",
          buttonClassName,
        )}
      >
        <svg
          viewBox="0 0 24 24"
          fill={optimisticFavorite ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="size-5"
        >
          <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.9a4.2 4.2 0 0 1 7.5 2.5c0 5.5-7.5 10.1-7.5 10.1Z" />
        </svg>
      </button>
    </form>
  );
}
