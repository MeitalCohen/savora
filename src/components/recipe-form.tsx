"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";

import { NEW_CATEGORY_VALUE } from "@/lib/categories";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { requestOfflineSyncAfterNavigation } from "@/lib/offline/client";
import {
  createRecipeAction,
  updateRecipeAction,
  type RecipeFormState,
} from "@/server/recipes/actions";
import type { RecipeDetailDto } from "@/server/recipes/service";

type ConfidenceValue = "HIGH" | "MEDIUM" | "LOW";
type StatusValue = "DRAFT" | "NEEDS_REVIEW" | "READY" | "ARCHIVED";
type DifficultyValue = "EASY" | "MEDIUM" | "HARD";

type IngredientRow = {
  key: string;
  name: string;
  quantity: string;
  unit: string;
  notes: string;
  isOptional: boolean;
  confidence: ConfidenceValue | "";
};

type StepRow = {
  key: string;
  text: string;
  durationMinutes: string;
  temperatureValue: string;
  temperatureUnit: string;
  notes: string;
};

export type CategoryOption = {
  id: string;
  name: string;
  parentId?: string | null;
  /** Pre-indented option label (own + shared hierarchy). */
  label?: string;
  isShared?: boolean;
  sharedBy?: string | null;
};

const STATUS_OPTIONS: StatusValue[] = ["DRAFT", "NEEDS_REVIEW", "READY", "ARCHIVED"];
const DIFFICULTY_OPTIONS: DifficultyValue[] = ["EASY", "MEDIUM", "HARD"];
const CONFIDENCE_OPTIONS: ConfidenceValue[] = ["HIGH", "MEDIUM", "LOW"];

/**
 * The form is split into three steps so editing never becomes one endless page:
 *   1. ingredients (plus the recipe name)
 *   2. preparation steps
 *   3. everything optional (description, times, servings, source)
 *
 * All three sections stay mounted and are only visually hidden, so the single server action
 * still receives one complete FormData payload — the wizard is purely a presentation layer.
 */

const STEP_KEYS = ["ingredients", "steps", "details"] as const;
type StepKey = (typeof STEP_KEYS)[number];

const STEP_LABELS: Record<StepKey, string> = {
  ingredients: he.form.stepIngredients,
  steps: he.form.stepSteps,
  details: he.form.stepDetails,
};

const LAST_STEP = STEP_KEYS.length - 1;

/** Builds exactly the shape the server schema validates (no React bookkeeping fields). */
function toIngredientsPayload(rows: IngredientRow[]) {
  return rows.map((row) => ({
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    notes: row.notes,
    isOptional: row.isOptional,
    confidence: row.confidence === "" ? null : row.confidence,
  }));
}

function toStepsPayload(rows: StepRow[]) {
  return rows.map((row) => ({
    text: row.text,
    durationMinutes: row.durationMinutes,
    temperatureValue: row.temperatureValue,
    temperatureUnit: row.temperatureUnit,
    notes: row.notes,
  }));
}

function toIngredientRows(recipe?: RecipeDetailDto): IngredientRow[] {
  if (!recipe || recipe.ingredients.length === 0) {
    return [{ key: "ing-0", name: "", quantity: "", unit: "", notes: "", isOptional: false, confidence: "" }];
  }

  return recipe.ingredients.map((ingredient, index) => ({
    key: `ing-${index}`,
    name: ingredient.name,
    quantity: ingredient.originalQuantityText ?? ingredient.quantity ?? "",
    unit: ingredient.unit ?? "",
    notes: ingredient.notes ?? "",
    isOptional: ingredient.isOptional,
    confidence: ingredient.confidence ?? "",
  }));
}

function toStepRows(recipe?: RecipeDetailDto): StepRow[] {
  if (!recipe || recipe.steps.length === 0) {
    return [
      {
        key: "step-0",
        text: "",
        durationMinutes: "",
        temperatureValue: "",
        temperatureUnit: "",
        notes: "",
      },
    ];
  }

  return recipe.steps.map((step, index) => ({
    key: `step-${index}`,
    text: step.text,
    durationMinutes: step.durationMinutes?.toString() ?? "",
    temperatureValue: step.temperatureValue ?? "",
    temperatureUnit: step.temperatureUnit ?? "",
    notes: step.notes ?? "",
  }));
}

/** Which wizard step a validation path belongs to ("ingredients.0.name" -> step 0). */
function stepForPath(path: string): number {
  if (
    path.startsWith("ingredients") ||
    path === "title" ||
    path === "categoryId" ||
    path === "newCategoryName"
  ) {
    return 0;
  }
  if (path.startsWith("steps")) return 1;
  return LAST_STEP;
}

type ClientIssue = { step: number; message: string; focusId?: string };

export function RecipeForm({
  recipe,
  categories,
  initialCategoryId,
}: {
  recipe?: RecipeDetailDto;
  /** The owner's folders, for the "put in an existing folder" select. */
  categories: CategoryOption[];
  /** Preselected folder for a new recipe opened from a folder view (`/recipes/new?category=…`). */
  initialCategoryId?: string;
}) {
  const isEdit = Boolean(recipe);
  const [ingredients, setIngredients] = useState<IngredientRow[]>(() => toIngredientRows(recipe));
  const [steps, setSteps] = useState<StepRow[]>(() => toStepRows(recipe));
  const [categoryChoice, setCategoryChoice] = useState(
    recipe?.category?.id ?? initialCategoryId ?? "",
  );
  const [step, setStep] = useState(0);
  const [clientError, setClientError] = useState<string | null>(null);

  const titleRef = useRef<HTMLInputElement>(null);
  const newCategoryRef = useRef<HTMLInputElement>(null);

  const [state, formAction, pending] = useActionState<RecipeFormState, FormData>(
    isEdit ? updateRecipeAction : createRecipeAction,
    null,
  );

  const updateIngredient = (index: number, patch: Partial<IngredientRow>) => {
    setIngredients((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const updateStep = (index: number, patch: Partial<StepRow>) => {
    setSteps((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const focusSoon = (id?: string) => {
    if (!id) return;
    setTimeout(() => {
      const element = document.getElementById(id);
      if (element) element.focus({ preventScroll: false });
    }, 0);
  };

  const goTo = (index: number, focusId?: string) => {
    setStep(Math.min(Math.max(index, 0), LAST_STEP));
    setClientError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    focusSoon(focusId);
  };

  const showIssue = (issue: ClientIssue) => {
    setStep(issue.step);
    setClientError(issue.message);
    window.scrollTo({ top: 0, behavior: "smooth" });
    focusSoon(issue.focusId);
  };

  /** Client-side pre-flight so a hidden step can never block the save silently. */
  const findIssue = (): ClientIssue | null => {
    const title = titleRef.current?.value.trim() ?? "";
    if (title === "") {
      return { step: 0, message: he.validation.titleRequired, focusId: "title" };
    }

    const brokenIngredient = ingredients.findIndex(
      (row) => row.name.trim() === "" && (row.quantity !== "" || row.unit !== "" || row.notes !== ""),
    );
    if (brokenIngredient !== -1) {
      return {
        step: 0,
        message: he.validation.ingredientNameRequired,
        focusId: `ingredient-name-${brokenIngredient}`,
      };
    }

    const brokenStep = steps.findIndex(
      (row) =>
        row.text.trim() === "" &&
        (row.durationMinutes !== "" || row.temperatureValue !== "" || row.notes !== ""),
    );
    if (brokenStep !== -1) {
      return {
        step: 1,
        message: he.validation.stepTextRequired,
        focusId: `step-text-${brokenStep}`,
      };
    }

    if (
      categoryChoice === NEW_CATEGORY_VALUE &&
      (newCategoryRef.current?.value.trim() ?? "") === ""
    ) {
      return {
        step: 0,
        message: he.categories.nameRequired,
        focusId: "newCategoryName",
      };
    }

    return null;
  };

  const handleNext = () => {
    const issue = findIssue();
    // Only block moving on when the problem is in the step the user is leaving.
    if (issue && issue.step === step) {
      setClientError(issue.message);
      focusSoon(issue.focusId);
      return;
    }
    goTo(step + 1);
  };

  const serverIssueStep =
    state && state.issues.length > 0 ? stepForPath(state.issues[0].path) : null;

  return (
    <form
      action={formAction}
      noValidate
      onSubmit={(event) => {
        const issue = findIssue();
        if (issue) {
          event.preventDefault();
          showIssue(issue);
          return;
        }
        // The save action redirects to the recipe page; refresh the offline copy as soon as
        // that navigation completes so the new/edited recipe is available without a connection.
        requestOfflineSyncAfterNavigation();
      }}
      className="flex flex-col gap-5"
    >
      {recipe ? <input type="hidden" name="id" value={recipe.id} /> : null}
      <input type="hidden" name="language" value={recipe?.language ?? "he"} />
      <input type="hidden" name="ingredients" value={JSON.stringify(toIngredientsPayload(ingredients))} />
      <input type="hidden" name="steps" value={JSON.stringify(toStepsPayload(steps))} />

      <ol className="flex flex-wrap items-center gap-2" aria-label={he.form.stepsNavAria}>
        {STEP_KEYS.map((key, index) => {
          const done = index < step;
          const active = index === step;
          const count =
            key === "ingredients" ? ingredients.length : key === "steps" ? steps.length : null;

          return (
            <li key={key} className="flex-1">
              <button
                type="button"
                onClick={() => goTo(index)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm transition-colors",
                  active
                    ? "border-accent bg-accent-soft font-medium text-accent"
                    : done
                      ? "border-line bg-surface text-ink hover:bg-paper"
                      : "border-line bg-surface text-muted hover:bg-paper",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                    active ? "bg-accent text-on-accent" : done ? "bg-success-soft text-success" : "bg-paper text-muted",
                  )}
                >
                  {done ? "✓" : index + 1}
                </span>
                <span className="truncate">{STEP_LABELS[key]}</span>
                {count !== null && count > 0 ? (
                  <span className="text-xs text-muted">({count})</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>

      {clientError ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {clientError}
        </p>
      ) : null}

      {state ? (
        <div role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
          <p className="font-medium">{state.message}</p>
          {state.issues.length > 0 ? (
            <ul className="mt-1 list-inside list-disc text-xs">
              {[...new Set(state.issues.map((issue) => issue.message))].map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}
          {serverIssueStep !== null && serverIssueStep !== step ? (
            <button
              type="button"
              className="mt-2 text-xs font-medium underline underline-offset-2"
              onClick={() => goTo(serverIssueStep)}
            >
              {he.form.goToStep}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Step 1 — name + ingredients */}
      <section hidden={step !== 0} className="card flex flex-col gap-4 p-5">
        <div>
          <label className="label" htmlFor="title">
            {he.fields.title}
          </label>
          <input
            ref={titleRef}
            id="title"
            name="title"
            className="field"
            defaultValue={recipe?.title ?? ""}
            placeholder={he.fields.titlePlaceholder}
            required
            maxLength={200}
          />
        </div>

        <div>
          <label className="label" htmlFor="categoryId">
            {he.fields.category}
          </label>
          <select
            id="categoryId"
            name="categoryId"
            className="field"
            value={categoryChoice}
            onChange={(event) => setCategoryChoice(event.target.value)}
          >
            <option value="">{he.fields.noCategory}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.label ?? category.name}
                {category.isShared
                  ? ` — ${
                      category.sharedBy
                        ? he.categories.sharedBy(category.sharedBy)
                        : he.categories.sharedBadge
                    }`
                  : ""}
              </option>
            ))}
            <option value={NEW_CATEGORY_VALUE}>{he.form.newCategoryOption}</option>
          </select>

          {categoryChoice === NEW_CATEGORY_VALUE ? (
            <div className="mt-2">
              <label className="label text-xs" htmlFor="newCategoryName">
                {he.form.newCategoryNameLabel}
              </label>
              <input
                ref={newCategoryRef}
                id="newCategoryName"
                name="newCategoryName"
                className="field"
                placeholder={he.form.newCategoryNamePlaceholder}
                maxLength={60}
              />
            </div>
          ) : null}

          <p className="hint">{he.form.categoryHint}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <h2 className="section-title">{he.form.ingredients}</h2>
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              setIngredients((rows) => [
                ...rows,
                {
                  key: `ing-${rows.length}-${Date.now()}`,
                  name: "",
                  quantity: "",
                  unit: "",
                  notes: "",
                  isOptional: false,
                  confidence: "",
                },
              ])
            }
          >
            {he.form.addIngredient}
          </button>
        </div>
        <p className="hint">{he.form.ingredientsHint}</p>

        <ul className="flex flex-col gap-3">
          {ingredients.map((ingredient, index) => (
            <li key={ingredient.key} className="rounded-xl border border-line bg-paper/60 p-3">
              <div className="flex items-center justify-between gap-2 pb-2">
                <span className="text-xs font-medium text-muted">{he.form.ingredientLabel(index + 1)}</span>
                {ingredients.length > 1 ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-danger hover:underline"
                    onClick={() => setIngredients((rows) => rows.filter((_, i) => i !== index))}
                    aria-label={he.form.removeIngredient}
                  >
                    {he.form.removeIngredient}
                  </button>
                ) : null}
              </div>

              <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <div>
                  <label className="label text-xs" htmlFor={`ingredient-name-${index}`}>
                    {he.fields.ingredientName}
                  </label>
                  <input
                    id={`ingredient-name-${index}`}
                    className="field"
                    value={ingredient.name}
                    onChange={(event) => updateIngredient(index, { name: event.target.value })}
                    placeholder={he.fields.ingredientNamePlaceholder}
                    maxLength={200}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor={`ingredient-quantity-${index}`}>
                    {he.fields.quantity}
                  </label>
                  <input
                    id={`ingredient-quantity-${index}`}
                    className="field"
                    value={ingredient.quantity}
                    onChange={(event) => updateIngredient(index, { quantity: event.target.value })}
                    placeholder={he.fields.quantityPlaceholder}
                    maxLength={50}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor={`ingredient-unit-${index}`}>
                    {he.fields.unit}
                  </label>
                  <input
                    id={`ingredient-unit-${index}`}
                    className="field"
                    value={ingredient.unit}
                    onChange={(event) => updateIngredient(index, { unit: event.target.value })}
                    placeholder={he.fields.unitPlaceholder}
                    maxLength={50}
                  />
                </div>
              </div>

              <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
                <div>
                  <label className="label text-xs" htmlFor={`ingredient-notes-${index}`}>
                    {he.fields.ingredientNotes}
                  </label>
                  <input
                    id={`ingredient-notes-${index}`}
                    className="field"
                    value={ingredient.notes}
                    onChange={(event) => updateIngredient(index, { notes: event.target.value })}
                    placeholder={he.fields.ingredientNotesPlaceholder}
                    maxLength={300}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor={`ingredient-confidence-${index}`}>
                    {he.form.confidence}
                  </label>
                  <select
                    id={`ingredient-confidence-${index}`}
                    className="field"
                    value={ingredient.confidence}
                    onChange={(event) =>
                      updateIngredient(index, {
                        confidence: event.target.value as IngredientRow["confidence"],
                      })
                    }
                  >
                    <option value="">{he.fields.notSet}</option>
                    {CONFIDENCE_OPTIONS.map((confidence) => (
                      <option key={confidence} value={confidence}>
                        {he.confidence[confidence]}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex items-end gap-2 pb-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    className="size-4 accent-accent"
                    checked={ingredient.isOptional}
                    onChange={(event) => updateIngredient(index, { isOptional: event.target.checked })}
                  />
                  {he.form.optional}
                </label>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Step 2 — preparation steps */}
      <section hidden={step !== 1} className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">{he.form.steps}</h2>
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              setSteps((rows) => [
                ...rows,
                {
                  key: `step-${rows.length}-${Date.now()}`,
                  text: "",
                  durationMinutes: "",
                  temperatureValue: "",
                  temperatureUnit: "",
                  notes: "",
                },
              ])
            }
          >
            {he.form.addStep}
          </button>
        </div>
        <p className="hint">{he.form.stepsStepHint}</p>

        <ol className="flex flex-col gap-3">
          {steps.map((stepRow, index) => (
            <li key={stepRow.key} className="rounded-xl border border-line bg-paper/60 p-3">
              <div className="flex items-center justify-between gap-2 pb-2">
                <span className="text-xs font-medium text-muted">{he.form.stepLabel(index + 1)}</span>
                {steps.length > 1 ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-danger hover:underline"
                    onClick={() => setSteps((rows) => rows.filter((_, i) => i !== index))}
                    aria-label={he.form.removeStep}
                  >
                    {he.form.removeStep}
                  </button>
                ) : null}
              </div>

              <div>
                <label className="sr-only" htmlFor={`step-text-${index}`}>
                  {he.fields.stepText}
                </label>
                <textarea
                  id={`step-text-${index}`}
                  className="field min-h-16"
                  value={stepRow.text}
                  onChange={(event) => updateStep(index, { text: event.target.value })}
                  placeholder={he.fields.stepTextPlaceholder}
                  maxLength={2000}
                />
              </div>

              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <div>
                  <label className="label text-xs" htmlFor={`step-duration-${index}`}>
                    {he.fields.durationMinutes}
                  </label>
                  <input
                    id={`step-duration-${index}`}
                    type="number"
                    min={0}
                    step={1}
                    className="field"
                    value={stepRow.durationMinutes}
                    onChange={(event) => updateStep(index, { durationMinutes: event.target.value })}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor={`step-temp-${index}`}>
                    {he.fields.temperature}
                  </label>
                  <input
                    id={`step-temp-${index}`}
                    className="field"
                    value={stepRow.temperatureValue}
                    onChange={(event) => updateStep(index, { temperatureValue: event.target.value })}
                    placeholder="180"
                    maxLength={20}
                  />
                </div>
                <div>
                  <label className="label text-xs" htmlFor={`step-temp-unit-${index}`}>
                    {he.fields.temperatureUnit}
                  </label>
                  <input
                    id={`step-temp-unit-${index}`}
                    className="field"
                    value={stepRow.temperatureUnit}
                    onChange={(event) => updateStep(index, { temperatureUnit: event.target.value })}
                    placeholder="°C"
                    maxLength={10}
                  />
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Step 3 — everything optional */}
      <div hidden={step !== 2} className="flex flex-col gap-4">
        <p className="hint">{he.form.detailsHint}</p>

        <section className="card flex flex-col gap-4 p-5">
          <h2 className="section-title">{he.form.basics}</h2>

          <div>
            <label className="label" htmlFor="description">
              {he.fields.description}
            </label>
            <textarea
              id="description"
              name="description"
              className="field min-h-20"
              defaultValue={recipe?.description ?? ""}
              maxLength={2000}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="status">
                {he.fields.status}
              </label>
              <select
                id="status"
                name="status"
                className="field"
                defaultValue={
                  // Saving is the confirmation step: a draft that is saved becomes ready unless
                  // the user explicitly chooses another status.
                  recipe === undefined || recipe.status === "DRAFT" || recipe.status === "NEEDS_REVIEW"
                    ? "READY"
                    : recipe.status
                }
              >
                {STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {he.status[status]}
                  </option>
                ))}
              </select>
              <p className="hint">{he.form.statusHint}</p>
            </div>

            <div>
              <label className="label" htmlFor="difficulty">
                {he.fields.difficulty}
              </label>
              <select
                id="difficulty"
                name="difficulty"
                className="field"
                defaultValue={recipe?.difficulty ?? ""}
              >
                <option value="">{he.fields.notSet}</option>
                {DIFFICULTY_OPTIONS.map((difficulty) => (
                  <option key={difficulty} value={difficulty}>
                    {he.difficulty[difficulty]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="notes">
              {he.fields.notes}
            </label>
            <textarea
              id="notes"
              name="notes"
              className="field min-h-20"
              defaultValue={recipe?.notes ?? ""}
              placeholder={he.fields.notesPlaceholder}
              maxLength={4000}
            />
          </div>
        </section>

        <section className="card flex flex-col gap-4 p-5">
          <h2 className="section-title">{he.form.timing}</h2>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="prepTime">
                {he.fields.prepTime}
              </label>
              <input
                id="prepTime"
                name="prepTime"
                type="number"
                min={0}
                step={1}
                className="field"
                defaultValue={recipe?.prepTimeMinutes ?? ""}
              />
            </div>
            <div>
              <label className="label" htmlFor="cookTime">
                {he.fields.cookTime}
              </label>
              <input
                id="cookTime"
                name="cookTime"
                type="number"
                min={0}
                step={1}
                className="field"
                defaultValue={recipe?.cookTimeMinutes ?? ""}
              />
            </div>
            <div>
              <label className="label" htmlFor="totalTime">
                {he.fields.totalTime}
              </label>
              <input
                id="totalTime"
                name="totalTime"
                type="number"
                min={0}
                step={1}
                className="field"
                defaultValue={recipe?.totalTimeMinutes ?? ""}
              />
            </div>
          </div>

          <div className="sm:max-w-xs">
            <label className="label" htmlFor="servings">
              {he.fields.servings}
            </label>
            <input
              id="servings"
              name="servings"
              type="text"
              className="field"
              defaultValue={recipe?.servingsText ?? recipe?.servings ?? ""}
              placeholder="4"
              maxLength={30}
            />
            <p className="hint">{he.form.servingsHint}</p>
          </div>
        </section>

        <section className="card flex flex-col gap-4 p-5">
          <h2 className="section-title">{he.form.source}</h2>
          <div>
            <label className="label" htmlFor="sourceUrl">
              {he.fields.sourceUrl}
            </label>
            <input
              id="sourceUrl"
              name="sourceUrl"
              type="url"
              dir="ltr"
              className="field text-start"
              defaultValue={recipe?.sources[0]?.sourceUrl ?? ""}
              placeholder={he.fields.sourceUrlPlaceholder}
              maxLength={2000}
            />
            <p className="hint">{he.form.sourceHint}</p>
          </div>
        </section>
      </div>

      <div className="sticky bottom-0 z-10 rounded-xl border border-line bg-surface/95 px-3 py-2 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          {step > 0 ? (
            <button type="button" className="btn-secondary" onClick={() => goTo(step - 1)} disabled={pending}>
              {he.form.back}
            </button>
          ) : null}

          <span className="text-xs text-muted">{he.form.stepCounter(step + 1, STEP_KEYS.length)}</span>

          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Link href={recipe ? `/recipes/${recipe.id}` : "/"} className="btn-ghost">
              {he.form.cancel}
            </Link>
            {step < LAST_STEP ? (
              <button type="button" className="btn-secondary" onClick={handleNext} disabled={pending}>
                {he.form.next}
              </button>
            ) : null}
            <button type="submit" className="btn-primary" disabled={pending}>
              {pending ? he.form.saving : he.form.save}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
