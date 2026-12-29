import Link from "next/link";

import { categoryColor } from "@/lib/category-colors";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { trashRecipeAction } from "@/server/recipes/actions";
import type { RecipeSummaryDto } from "@/server/recipes/service";

import { ConfirmActionButton, TrashIcon } from "./confirm-action-button";
import { FavoriteButton } from "./favorite-button";
import { OutcomeChip } from "./outcome-chip";
import { RecipeSourceTag } from "./recipe-source-tag";

function FolderIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z" />
    </svg>
  );
}

export function RecipeCard({
  recipe,
  selectionFormId,
  isOwned = true,
}: {
  recipe: RecipeSummaryDto;
  /** When set, the card gets a checkbox associated with the library's selection form. */
  selectionFormId?: string;
  /** Shared-folder recipes are read-only for the viewer: hide owner-only actions and selection. */
  isOwned?: boolean;
}) {
  const time = recipe.totalTimeMinutes ?? recipe.prepTimeMinutes ?? recipe.cookTimeMinutes;
  const folderColor = recipe.category ? categoryColor(recipe.category.id) : null;

  return (
    <li
      className={cn(
        "card group flex flex-col gap-2 rounded-xl p-3 transition-colors hover:border-accent/40",
        isOwned && selectionFormId && "has-checked:border-accent has-checked:bg-accent-soft/30",
      )}
    >
      {/* Title first: the checkbox and title always start at the top of the card, so cards
          with and without a folder stay aligned. Folder/shared tags sit below the title. */}
      <div className="flex items-start gap-1.5">
        {selectionFormId ? (
          isOwned ? (
            <label
              className="mt-0.5 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-paper has-checked:bg-accent-soft"
              title={he.shoppingList.selectRecipe(recipe.title)}
            >
              <input
                type="checkbox"
                name="recipeIds"
                value={recipe.id}
                form={selectionFormId}
                aria-label={he.shoppingList.selectRecipe(recipe.title)}
                className="size-4 accent-accent"
              />
            </label>
          ) : (
            // Reserve the checkbox column so shared (read-only) cards align with the rest.
            <span aria-hidden className="mt-0.5 size-8 shrink-0" />
          )
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-start gap-x-1.5 gap-y-1">
            <Link href={`/recipes/${recipe.id}`} className="min-w-0 flex-1">
              <h3 className="line-clamp-2 text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink underline underline-offset-2 group-hover:text-accent">
                {recipe.title}
              </h3>
            </Link>
            <RecipeSourceTag recipe={recipe} className="px-2 py-0.5 text-[10px]" />
          </div>

          {recipe.category || recipe.status !== "READY" || !isOwned ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {recipe.category ? (
                <Link
                  href={`/?category=${recipe.category.id}`}
                  className="inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold leading-none underline underline-offset-2 transition-colors hover:brightness-95"
                  style={
                    folderColor
                      ? {
                          color: folderColor.color,
                          backgroundColor: folderColor.soft,
                          borderColor: folderColor.border,
                        }
                      : undefined
                  }
                  title={`${he.recipe.categoryLabel}: ${recipe.category.name}`}
                >
                  <FolderIcon className="size-3.5 shrink-0" />
                  <span className="max-w-40 truncate">{recipe.category.name}</span>
                </Link>
              ) : null}

              {recipe.status !== "READY" ? (
                <span className="chip w-fit px-2 py-0.5 text-[10px] bg-accent-soft text-accent">
                  {he.status[recipe.status]}
                </span>
              ) : null}

              {!isOwned ? (
                <span className="chip max-w-40 truncate bg-paper px-2 py-0.5 text-[10px] text-muted">
                  {he.recipe.sharedBadge} · {recipe.ownerName}
                </span>
              ) : null}
            </div>
          ) : null}

          {recipe.description ? (
            <Link href={`/recipes/${recipe.id}`} className="block">
              <p className="line-clamp-2 text-xs leading-snug text-muted underline underline-offset-2">
                {recipe.description}
              </p>
            </Link>
          ) : null}
        </div>

        {isOwned ? (
          <div className="-me-1 -mt-1 flex shrink-0 items-center gap-0">
            <FavoriteButton recipeId={recipe.id} isFavorite={recipe.isFavorite} />
            <ConfirmActionButton
              action={trashRecipeAction}
              id={recipe.id}
              ariaLabel={he.trash.remove}
              trigger={<TrashIcon className="size-4" />}
              triggerClassName="flex size-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-danger-soft hover:text-danger"
              dialogTitle={he.trash.moveTitle}
              dialogBody={he.trash.moveBody(recipe.title)}
              confirmLabel={he.trash.moveConfirm}
              cancelLabel={he.trash.cancel}
            />
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted">
        <OutcomeChip outcome={recipe.latestOutcome} className="px-2 py-0.5 text-[10px]" />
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
        <span aria-hidden="true">·</span>
        <span>{he.card.savedOn(formatDate(recipe.createdAt))}</span>
      </div>
    </li>
  );
}
