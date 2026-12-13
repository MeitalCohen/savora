import Link from "next/link";

import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { trashRecipeAction } from "@/server/recipes/actions";
import type { RecipeSummaryDto } from "@/server/recipes/service";

import { ConfirmActionButton, TrashIcon } from "./confirm-action-button";
import { FavoriteButton } from "./favorite-button";
import { OutcomeChip } from "./outcome-chip";

export function RecipeCard({ recipe }: { recipe: RecipeSummaryDto }) {
  const time = recipe.totalTimeMinutes ?? recipe.prepTimeMinutes ?? recipe.cookTimeMinutes;

  return (
    <li className="card group flex flex-col gap-2 p-4 transition-colors hover:border-accent/40">
      {/* Title, status, and description are one link; the star and trash stay on the top edge. */}
      <div className="flex items-start gap-2">
        <Link href={`/recipes/${recipe.id}`} className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 className="text-base font-semibold leading-snug text-ink group-hover:text-accent">
            {recipe.title}
          </h3>

          {recipe.status !== "READY" ? (
            <span className="chip w-fit bg-accent-soft text-accent">{he.status[recipe.status]}</span>
          ) : null}

          {recipe.description ? (
            <p className="line-clamp-2 text-sm leading-relaxed text-muted">{recipe.description}</p>
          ) : null}
        </Link>

        <div className="-me-1.5 -mt-1.5 flex shrink-0 items-center gap-0.5">
          <FavoriteButton recipeId={recipe.id} isFavorite={recipe.isFavorite} />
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
        </div>
      </div>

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
      </div>

      {/* Provenance: when it was saved, and where it came from. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-2 text-xs text-muted">
        <span>{he.card.savedOn(formatDate(recipe.createdAt))}</span>

        {recipe.sourceUrl ? (
          <>
            <span aria-hidden="true">·</span>
            <a
              href={recipe.sourceUrl}
              target="_blank"
              rel="noreferrer noopener"
              dir="ltr"
              title={recipe.sourceUrl}
              aria-label={he.card.openSource}
              className="inline-flex min-w-0 max-w-[18rem] items-center gap-1 text-accent underline-offset-2 hover:underline"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                aria-hidden="true"
                className="size-3.5 shrink-0"
              >
                <path
                  d="M10 13.5a3.5 3.5 0 0 0 5 0l3-3a3.54 3.54 0 0 0-5-5l-1.5 1.5M14 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.54 3.54 0 0 0 5 5l1.5-1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="truncate">{recipe.sourceUrl}</span>
            </a>
          </>
        ) : null}
      </div>
    </li>
  );
}
