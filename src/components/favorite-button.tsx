"use client";

import { useOptimistic } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { requestOfflineSync } from "@/lib/offline/client";
import { toggleFavoriteAction } from "@/server/recipes/actions";

/**
 * Star toggle for a recipe.
 *
 * The star flips instantly (`useOptimistic`) and the server action + revalidation follow, so
 * starring a recipe never feels like a page reload. Works without JS too: it is a plain form
 * with the target state in a hidden field.
 */
export function FavoriteButton({
  recipeId,
  isFavorite,
  className,
}: {
  recipeId: string;
  isFavorite: boolean;
  className?: string;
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
          "flex size-10 items-center justify-center rounded-full text-lg leading-none transition-colors",
          optimisticFavorite
            ? "text-star hover:bg-warning-soft"
            : "text-muted hover:bg-warning-soft hover:text-star",
        )}
      >
        <span aria-hidden="true">{optimisticFavorite ? "★" : "☆"}</span>
      </button>
    </form>
  );
}
