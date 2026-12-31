/* eslint-disable @next/next/no-html-link-for-pages -- the "back to library" link below is a
   deliberate full-page navigation so it keeps working inside in-app browsers (Telegram/Savari). */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CookedForm } from "@/components/cooked-form";
import { ConfirmActionButton, TrashIcon } from "@/components/confirm-action-button";
import { ExportRecipeDialog } from "@/components/export-recipe-dialog";
import { FavoriteButton } from "@/components/favorite-button";
import { OutcomeChip, RatingStars } from "@/components/outcome-chip";
import { RecipeIngredients } from "@/components/recipe-ingredients";
import { RecipeSourceTag } from "@/components/recipe-source-tag";
import { RecipeVoice } from "@/components/recipe-voice";
import { categoryColor } from "@/lib/category-colors";
import { formatDate, todayDateInput } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { buildRecipeExportText } from "@/lib/recipe-export";
import { buildIngredientSpeechLines, buildStepSpeechLines } from "@/lib/recipe-speech";
import { daysUntilPurge } from "@/lib/trash";
import { getCurrentUser, requireUser } from "@/server/auth/current-user";
import {
  approveRecipeAction,
  purgeRecipeAction,
  restoreRecipeAction,
  trashRecipeAction,
} from "@/server/recipes/actions";
import { getRecipe } from "@/server/recipes/service";
import { getCurrentShoppingList } from "@/server/shopping-list/service";

type PageProps = { params: Promise<{ id: string }> };
type DetailSearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  // Metadata runs alongside the page render, so it must not throw a redirect of its own.
  const user = await getCurrentUser();
  if (!user) return { title: he.app.name };

  const recipe = await getRecipe(user.id, id);
  return { title: recipe?.title ?? he.errors.notFoundTitle };
}

export default async function RecipePage({
  params,
  searchParams,
}: PageProps & { searchParams: DetailSearchParams }) {
  const user = await requireUser();
  const { id } = await params;
  const { restored, approved } = await searchParams;
  const justRestored = restored === "1";
  const justApproved = approved === "1";

  const [recipe, currentShoppingList] = await Promise.all([
    getRecipe(user.id, id),
    getCurrentShoppingList(user.id),
  ]);

  if (!recipe) notFound();

  const isOwner = recipe.ownerId === user.id;
  const categoryTag = recipe.category ? categoryColor(recipe.category.id) : null;
  const exportText = buildRecipeExportText(recipe);
  const ingredientSpeech = buildIngredientSpeechLines(recipe.ingredients);
  const stepSpeech = buildStepSpeechLines(recipe.steps);
  const unapproved = recipe.status === "DRAFT" || recipe.status === "NEEDS_REVIEW";

  const missing: string[] = [];
  if (recipe.ingredients.length === 0) missing.push(he.recipe.missing.ingredients);
  if (recipe.steps.length === 0) missing.push(he.recipe.missing.steps);
  if (recipe.servings === null && recipe.servingsText === null) {
    missing.push(he.recipe.missing.servings);
  }
  if (
    recipe.prepTimeMinutes === null &&
    recipe.cookTimeMinutes === null &&
    recipe.totalTimeMinutes === null
  ) {
    missing.push(he.recipe.missing.time);
  }
  if (recipe.description === null) missing.push(he.recipe.missing.description);

  const meta: Array<{ label: string; value: string }> = [];
  if (recipe.prepTimeMinutes !== null) {
    meta.push({
      label: he.recipe.meta.prep,
      value: `${recipe.prepTimeMinutes} ${he.recipe.meta.minutes}`,
    });
  }
  if (recipe.cookTimeMinutes !== null) {
    meta.push({
      label: he.recipe.meta.cook,
      value: `${recipe.cookTimeMinutes} ${he.recipe.meta.minutes}`,
    });
  }
  if (recipe.totalTimeMinutes !== null) {
    meta.push({
      label: he.recipe.meta.total,
      value: `${recipe.totalTimeMinutes} ${he.recipe.meta.minutes}`,
    });
  }
  if (recipe.servings !== null || recipe.servingsText !== null) {
    meta.push({
      label: he.recipe.meta.servings,
      value: recipe.servingsText ?? recipe.servings ?? "",
    });
  }
  if (recipe.difficulty !== null) {
    meta.push({ label: he.recipe.meta.difficulty, value: he.difficulty[recipe.difficulty] });
  }

  return (
    <article className="flex flex-col gap-5">
      <div>
        {/* Plain anchor: a recipe opened from a bot link must always be able to return home,
            including in in-app browsers where the client router can get stuck. */}
        <a
          href="/"
          className="text-sm text-muted underline underline-offset-2 hover:text-accent"
        >
          {he.recipe.backToLibrary}
        </a>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-ink sm:text-3xl">{recipe.title}</h1>
            <RecipeSourceTag recipe={recipe} />
            {recipe.category ? (
              <Link
                href={`/?category=${recipe.category.id}`}
                className="chip border underline underline-offset-2"
                style={
                  categoryTag
                    ? {
                        color: categoryTag.color,
                        backgroundColor: categoryTag.soft,
                        borderColor: categoryTag.border,
                      }
                    : undefined
                }
                title={`${he.recipe.categoryLabel}: ${recipe.category.name}`}
              >
                {recipe.category.name}
              </Link>
            ) : null}
            {recipe.status !== "READY" ? (
              <span className="chip bg-accent-soft text-accent">{he.status[recipe.status]}</span>
            ) : null}
          </div>
          {recipe.description ? (
            <p className="max-w-2xl text-sm leading-relaxed text-muted">{recipe.description}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <OutcomeChip outcome={recipe.latestOutcome} />
            <span>{he.recipe.attemptedTimes(recipe.attemptCount)}</span>
            {recipe.latestCookedAt ? (
              <span>
                · {he.card.lastCooked} {formatDate(recipe.latestCookedAt)}
              </span>
            ) : null}
          </div>
        </div>

        {recipe.deletedAt === null ? (
          <div className="flex flex-wrap items-center gap-2">
            {isOwner ? (
              <FavoriteButton recipeId={recipe.id} isFavorite={recipe.isFavorite} />
            ) : null}
            <ExportRecipeDialog
              recipeId={recipe.id}
              recipeTitle={recipe.title}
              content={exportText}
            />
            {isOwner ? (
              <>
                <Link href={`/recipes/${recipe.id}/edit`} className="btn-secondary">
                  {he.recipe.edit}
                </Link>
                <ConfirmActionButton
                  action={trashRecipeAction}
                  id={recipe.id}
                  ariaLabel={he.trash.remove}
                  trigger={<TrashIcon className="size-5" />}
                  triggerClassName="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-surface text-muted transition-colors hover:border-danger/40 hover:bg-danger-soft hover:text-danger"
                  dialogTitle={he.trash.moveTitle}
                  dialogBody={he.trash.moveBody(recipe.title)}
                  confirmLabel={he.trash.moveConfirm}
                  cancelLabel={he.trash.cancel}
                />
              </>
            ) : null}
          </div>
        ) : null}
      </header>

      {recipe.imageUrl ? (
        <div className="overflow-hidden rounded-2xl border border-line bg-paper">
          {/* eslint-disable-next-line @next/next/no-img-element -- authenticated same-origin image route */}
          <img
            src={recipe.imageUrl}
            alt={he.form.imageAlt(recipe.title)}
            className="aspect-[16/9] max-h-[28rem] w-full object-cover"
          />
        </div>
      ) : null}

      {!isOwner ? (
        <div
          role="status"
          className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent"
        >
          <p className="font-medium">
            {he.recipe.sharedBadge} · {recipe.ownerName}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed">{he.recipe.sharedReadOnly}</p>
        </div>
      ) : null}

      {justApproved && !unapproved && recipe.deletedAt === null ? (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success"
        >
          <span className="font-medium">{he.recipe.approvedNotice}</span>
        </div>
      ) : null}

      {justRestored && recipe.deletedAt === null ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success"
        >
          <span className="font-medium">{he.trash.restoreDone}</span>
          <Link
            href={`/recipes/${recipe.id}`}
            className="text-xs underline underline-offset-2"
          >
            {he.common.cancel}
          </Link>
        </div>
      ) : null}

      {recipe.deletedAt !== null ? (
        <div className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          <p className="font-medium">{he.trash.inTrashTitle}</p>
          <p className="mt-0.5 text-xs leading-relaxed">
            {he.trash.inTrashBody(daysUntilPurge(recipe.deletedAt))}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <form action={restoreRecipeAction}>
              <input type="hidden" name="id" value={recipe.id} />
              <button type="submit" className="btn-secondary">
                {he.trash.restore}
              </button>
            </form>
            <ConfirmActionButton
              action={purgeRecipeAction}
              id={recipe.id}
              ariaLabel={he.trash.purge}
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
            <Link href="/trash" className="btn-ghost">
              {he.trash.backToTrash}
            </Link>
          </div>
        </div>
      ) : null}

      {recipe.deletedAt === null && unapproved && isOwner ? (
        <div className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-accent">
          <p className="font-medium">{he.recipe.draftNoticeTitle}</p>
          <p className="mt-0.5 text-xs leading-relaxed">
            {recipe.attemptCount > 0 ? he.recipe.draftNoticeCookedBody : he.recipe.draftNoticeBody}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <form action={approveRecipeAction}>
              <input type="hidden" name="id" value={recipe.id} />
              <button type="submit" className="btn-primary">
                {he.recipe.approve}
              </button>
            </form>
            <Link href={`/recipes/${recipe.id}/edit`} className="btn-secondary">
              {he.recipe.reviewDraft}
            </Link>
          </div>
        </div>
      ) : null}

      {meta.length > 0 ? (
        <dl className="card grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
          {meta.map((entry) => (
            <div key={entry.label}>
              <dt className="text-xs text-muted">{entry.label}</dt>
              <dd className="mt-0.5 text-sm font-medium text-ink">{entry.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {missing.length > 0 ? (
        <div className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <p className="font-medium">{he.recipe.missingInfoTitle}</p>
          <p className="mt-0.5 text-xs">{he.recipe.missingInfoBody}</p>
          <ul className="mt-1 list-inside list-disc text-xs">
            {missing.map((entry) => (
              <li key={entry}>{entry}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {ingredientSpeech.length > 0 || stepSpeech.length > 0 ? (
        <RecipeVoice
          language={recipe.language}
          ingredients={ingredientSpeech}
          steps={stepSpeech}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.recipe.ingredients}</h2>
          {recipe.ingredients.length > 0 ? (
            <RecipeIngredients
              recipeId={recipe.id}
              ingredients={recipe.ingredients}
              hasShoppingList={currentShoppingList !== null}
              canAddToShoppingList={isOwner && recipe.deletedAt === null}
            />
          ) : (
            <p className="text-sm text-muted">{he.recipe.noIngredients}</p>
          )}
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.recipe.steps}</h2>
          {recipe.steps.length > 0 ? (
            <ol className="flex flex-col gap-3">
              {recipe.steps.map((step) => (
                <li key={step.id} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent"
                  >
                    {step.position + 1}
                  </span>
                  <div className="flex flex-col gap-1">
                    <p className="text-sm leading-relaxed text-ink">{step.text}</p>
                    {step.durationMinutes !== null || step.temperatureValue !== null ? (
                      <p className="text-xs text-muted">
                        {[
                          step.durationMinutes !== null
                            ? `${step.durationMinutes} ${he.recipe.meta.minutes}`
                            : null,
                          step.temperatureValue !== null
                            ? `${step.temperatureValue}${step.temperatureUnit ? ` ${step.temperatureUnit}` : ""}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                    {step.notes ? <p className="text-xs text-muted">{step.notes}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">{he.recipe.noSteps}</p>
          )}
        </section>
      </div>

      {recipe.notes ? (
        <section className="card flex flex-col gap-2 p-5">
          <h2 className="section-title">{he.recipe.notes}</h2>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{recipe.notes}</p>
        </section>
      ) : null}

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.recipe.sources}</h2>
        {recipe.sources.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {recipe.sources.map((source) => (
              <li key={source.id} className="flex flex-wrap items-center gap-2 text-sm">
                {source.sourceUrl ? (
                  <a
                    href={source.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    dir="ltr"
                    className="max-w-full truncate text-accent underline underline-offset-2"
                  >
                    {source.sourceUrl}
                  </a>
                ) : null}
                <span className="chip bg-paper text-muted">{he.sourceType[source.sourceType]}</span>
                <span className="chip bg-paper text-muted">{source.platform}</span>
                {source.accessStatus !== "SUCCESS" ? (
                  <span className="chip bg-warning-soft text-warning">
                    {he.accessStatus[source.accessStatus]}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{he.sourceType.MANUAL}</p>
        )}
      </section>

      {recipe.deletedAt === null && isOwner ? (
        <CookedForm recipeId={recipe.id} today={todayDateInput()} />
      ) : null}

      <section className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.recipe.cookingHistory}</h2>
        {recipe.attempts.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {recipe.attempts.map((attempt) => (
              <li key={attempt.id} className="rounded-xl border border-line bg-paper/50 p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <OutcomeChip outcome={attempt.outcome} />
                  <span className="text-muted">{formatDate(attempt.cookedAt)}</span>
                  <RatingStars rating={attempt.rating} />
                </div>
                {attempt.changesMade ? (
                  <p className="mt-2 text-sm text-ink">
                    <span className="text-xs font-medium text-muted">{he.cooked.changes}: </span>
                    {attempt.changesMade}
                  </p>
                ) : null}
                {attempt.notes ? (
                  <p className="mt-1 text-sm text-ink">
                    <span className="text-xs font-medium text-muted">{he.cooked.notes}: </span>
                    {attempt.notes}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{he.recipe.noAttempts}</p>
        )}
      </section>
    </article>
  );
}
