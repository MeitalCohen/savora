import Link from "next/link";

import { categoryColor } from "@/lib/category-colors";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { trashRecipeAction } from "@/server/recipes/actions";
import type { RecipeSummaryDto } from "@/server/recipes/service";

import { ConfirmActionButton, TrashIcon } from "./confirm-action-button";
import { FavoriteButton } from "./favorite-button";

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

function ClockIcon({ className }: { className?: string }) {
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
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

/** Soft placeholder drawn when a recipe has no dish photo yet. */
function DishPlaceholderIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M8 34h48a24 24 0 0 1-48 0Z" />
      <path d="M4 50h56" />
      <path d="M32 30c0-7 4-12 10-14-1 6-4 11-10 14Z" />
      <path d="M32 30c-1-6-4-10-9-12 1 5 4 9 9 12Z" />
    </svg>
  );
}

/**
 * Library card: the dish photo leads, then the title and cooking time. Favorite / selection
 * controls float over the photo and the trash action stays a quiet icon in the footer, keeping
 * the food — not the controls — the focus of the grid.
 */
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
  const hasBadges = recipe.category || recipe.status !== "READY" || !isOwned;

  return (
    <li
      className={cn(
        "card group flex flex-col overflow-hidden rounded-2xl transition-colors hover:border-accent/40",
        isOwned && selectionFormId && "has-checked:border-accent has-checked:bg-accent-soft/30",
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-field">
        <Link href={`/recipes/${recipe.id}`} className="block size-full">
          {recipe.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- authenticated same-origin image route
            <img
              src={recipe.imageUrl}
              alt={recipe.title}
              loading="lazy"
              className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <span
              role="img"
              aria-label={he.card.noImage}
              className="flex size-full items-center justify-center bg-[linear-gradient(135deg,var(--field),var(--paper))] text-accent/40"
            >
              <DishPlaceholderIcon className="size-14" />
            </span>
          )}
        </Link>

        {isOwned ? (
          <FavoriteButton
            recipeId={recipe.id}
            isFavorite={recipe.isFavorite}
            className="absolute end-2 top-2 z-10"
            buttonClassName="bg-surface/95 shadow-sm backdrop-blur hover:bg-surface"
          />
        ) : null}

        {selectionFormId && isOwned ? (
          <label
            className="absolute start-2 top-2 z-10 flex size-9 cursor-pointer items-center justify-center rounded-full bg-surface/95 shadow-sm backdrop-blur transition-colors hover:bg-surface has-checked:bg-accent-soft"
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
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <Link href={`/recipes/${recipe.id}`} className="min-w-0">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-tight tracking-[-0.01em] text-ink transition-colors group-hover:text-accent">
            {recipe.title}
          </h3>
        </Link>

        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-xs text-muted">
            {time !== null ? (
              <>
                <ClockIcon className="size-3.5 shrink-0" />
                <span>{he.card.cookingTime(time)}</span>
              </>
            ) : null}
          </span>

          {isOwned ? (
            <ConfirmActionButton
              action={trashRecipeAction}
              id={recipe.id}
              ariaLabel={he.trash.remove}
              trigger={<TrashIcon className="size-4" />}
              triggerClassName="flex size-8 shrink-0 items-center justify-center rounded-full text-muted/70 transition-colors hover:bg-danger-soft hover:text-danger"
              dialogTitle={he.trash.moveTitle}
              dialogBody={he.trash.moveBody(recipe.title)}
              confirmLabel={he.trash.moveConfirm}
              cancelLabel={he.trash.cancel}
            />
          ) : null}
        </div>

        {hasBadges ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {recipe.category ? (
              <Link
                href={`/?category=${recipe.category.id}`}
                className="inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold leading-none transition-colors hover:brightness-95"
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
                <span className="max-w-28 truncate">{recipe.category.name}</span>
              </Link>
            ) : null}

            {recipe.status !== "READY" ? (
              <span className="chip w-fit bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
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
      </div>
    </li>
  );
}
