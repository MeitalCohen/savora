"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { he } from "@/lib/i18n/he";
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

const STATUS_OPTIONS: StatusValue[] = ["DRAFT", "NEEDS_REVIEW", "READY", "ARCHIVED"];
const DIFFICULTY_OPTIONS: DifficultyValue[] = ["EASY", "MEDIUM", "HARD"];
const CONFIDENCE_OPTIONS: ConfidenceValue[] = ["HIGH", "MEDIUM", "LOW"];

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

export function RecipeForm({ recipe }: { recipe?: RecipeDetailDto }) {
  const isEdit = Boolean(recipe);
  const [ingredients, setIngredients] = useState<IngredientRow[]>(() => toIngredientRows(recipe));
  const [steps, setSteps] = useState<StepRow[]>(() => toStepRows(recipe));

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

  return (
    <form action={formAction} className="flex flex-col gap-6">
      {recipe ? <input type="hidden" name="id" value={recipe.id} /> : null}
      <input type="hidden" name="language" value={recipe?.language ?? "he"} />
      <input type="hidden" name="ingredients" value={JSON.stringify(toIngredientsPayload(ingredients))} />
      <input type="hidden" name="steps" value={JSON.stringify(toStepsPayload(steps))} />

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
        </div>
      ) : null}

      <section className="card flex flex-col gap-4 p-5">
        <h2 className="section-title">{he.form.basics}</h2>

        <div>
          <label className="label" htmlFor="title">
            {he.fields.title}
          </label>
          <input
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
              defaultValue={recipe?.status ?? "READY"}
            >
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {he.status[status]}
                </option>
              ))}
            </select>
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
          <p className="hint">{he.fields.notSet}? משאירים ריק — לא ממציאים מספר.</p>
        </div>
      </section>

      <section className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                    className="size-4 accent-[--color-accent]"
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

      <section className="card flex flex-col gap-3 p-5">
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

        <ol className="flex flex-col gap-3">
          {steps.map((step, index) => (
            <li key={step.key} className="rounded-xl border border-line bg-paper/60 p-3">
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
                  value={step.text}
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
                    value={step.durationMinutes}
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
                    value={step.temperatureValue}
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
                    value={step.temperatureUnit}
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

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.form.saving : he.form.save}
        </button>
        <Link href={recipe ? `/recipes/${recipe.id}` : "/"} className="btn-ghost">
          {he.form.cancel}
        </Link>
      </div>
    </form>
  );
}
