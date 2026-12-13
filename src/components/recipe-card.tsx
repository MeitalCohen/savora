import Link from "next/link";

import { he } from "@/lib/i18n/he";
import type { RecipeSummaryDto } from "@/server/recipes/service";

import { trashRecipeAction } from "@/server/recipes/actions";

import { ConfirmActionButton, TrashIcon } from "./confirm-action-button";
import { FavoriteButton } from "./favorite-button";
import { OutcomeChip } from "./outcome-chip";

export function RecipeCard({ recipe }: { recipe: RecipeSummaryDto }) {
  const time = recipe.totalTimeMinutes ?? recipe.prepTimeMinutes ?? recipe.cookTimeMinutes;

  return (
    <li className="card group flex flex-col gap-3 p-4 transition-colors hover:border-accent/40">
      <Link href={`/recipes/${recipe.id}`} className="flex flex-1 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold leading-snug text-ink group-hover:text-accent">
            {recipe.title}
          </h3>
          {recipe.status !== "READY" ? (
            <span className="chip shrink-0 bg-accent-soft text-accent">
              {he.status[recipe.status]}
            </span>
          ) : null}
        </div>

        {recipe.description ? (
          <p className="line-clamp-2 text-sm leading-relaxed text-muted">{recipe.description}</p>
        ) : null}
      </Link>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <OutcomeChip outcome={recipe.latestOutcome} />
        {recipe.attemptCount > 1 ? <span>{he.card.cookedTimes(recipe.attemptCount)}</span> : null}
        <span aria-hidden="true">·</span>
        <span>{he.card.ingredientsCount(recipe.ingredientCount)}</span>
        {time !== null ? (
          <>
            <span aria-hidden="true">·</span>
            <span>
              {time} {he.recipe.meta.minutes}
            </span>
          </>
        ) : null}
        {recipe.difficulty ? (
          <>
            <span aria-hidden="true">·</span>
            <span>{he.difficulty[recipe.difficulty]}</span>
          </>
        ) : null}

        <span className="ms-auto flex items-center gap-0.5">
          <FavoriteButton recipeId={recipe.id} isFavorite={recipe.isFavorite} className="-my-1" />
          <ConfirmActionButton
            action={trashRecipeAction}
            id={recipe.id}
            ariaLabel={he.trash.remove}
            trigger={<TrashIcon className="size-5" />}
            triggerClassName="flex size-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger"
            dialogTitle={he.trash.moveTitle}
            dialogBody={he.trash.moveBody(recipe.title)}
            confirmLabel={he.trash.moveConfirm}
            cancelLabel={he.trash.cancel}
          />
        </span>
      </div>
    </li>
  );
}
