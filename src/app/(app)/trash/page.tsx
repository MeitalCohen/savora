import type { Metadata } from "next";
import Link from "next/link";

import { ConfirmActionButton, TrashIcon } from "@/components/confirm-action-button";
import { RecipeSourceTag } from "@/components/recipe-source-tag";
import { he } from "@/lib/i18n/he";
import { daysUntilPurge, trashRetentionDays } from "@/lib/trash";
import { requireUser } from "@/server/auth/current-user";
import { purgeRecipeAction, restoreRecipeAction } from "@/server/recipes/actions";
import { listTrashedRecipes, purgeExpiredTrash } from "@/server/recipes/service";

export const metadata: Metadata = { title: he.trash.title };

export default async function TrashPage() {
  const user = await requireUser();

  // Opportunistic sweep, so the retention window is enforced even when the worker is off.
  await purgeExpiredTrash();
  const recipes = await listTrashedRecipes(user.id);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink">{he.trash.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{he.trash.subtitle}</p>
        </div>
        <Link href="/" className="btn-ghost">
          {he.recipe.backToLibrary}
        </Link>
      </header>

      {recipes.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
          <h2 className="text-lg font-semibold text-ink">{he.trash.emptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{he.trash.emptyBody}</p>
          <Link href="/" className="btn-primary mt-2">
            {he.recipe.backToLibrary}
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {recipes.map((recipe) => {
            const days = recipe.deletedAt ? daysUntilPurge(recipe.deletedAt) : trashRetentionDays();

            return (
              <li
                key={recipe.id}
                className="card flex flex-wrap items-center gap-3 p-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/recipes/${recipe.id}`}
                      className="font-medium text-ink underline-offset-2 hover:text-accent hover:underline"
                    >
                      {recipe.title}
                    </Link>
                    <RecipeSourceTag recipe={recipe} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {he.trash.remaining(days)}
                    <span aria-hidden="true"> · </span>
                    {he.card.ingredientsCount(recipe.ingredientCount)}
                  </p>
                </div>

                <form action={restoreRecipeAction}>
                  <input type="hidden" name="id" value={recipe.id} />
                  <button type="submit" className="btn-secondary">
                    {he.trash.restore}
                  </button>
                </form>

                <ConfirmActionButton
                  action={purgeRecipeAction}
                  id={recipe.id}
                  ariaLabel={`${he.trash.purge}: ${recipe.title}`}
                  trigger={
                    <span className="flex items-center gap-1.5">
                      <TrashIcon className="size-4" />
                      {he.trash.purge}
                    </span>
                  }
                  triggerClassName="btn-danger"
                  dialogTitle={he.trash.purgeTitle}
                  dialogBody={he.trash.purgeBody}
                  confirmLabel={he.trash.purgeConfirm}
                  cancelLabel={he.trash.cancel}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
