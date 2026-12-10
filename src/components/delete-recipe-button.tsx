"use client";

import { he } from "@/lib/i18n/he";
import { deleteRecipeAction } from "@/server/recipes/actions";

export function DeleteRecipeButton({ recipeId }: { recipeId: string }) {
  return (
    <form
      action={deleteRecipeAction}
      onSubmit={(event) => {
        if (!window.confirm(he.recipe.deleteConfirm)) event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={recipeId} />
      <button type="submit" className="btn-danger">
        {he.recipe.delete}
      </button>
    </form>
  );
}
