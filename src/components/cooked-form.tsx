"use client";

import { useActionState, useEffect, useRef } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { requestOfflineSync } from "@/lib/offline/client";
import { addCookingAttemptAction, type RecipeFormState } from "@/server/recipes/actions";

type OutcomeValue = "SUCCESSFUL" | "UNSUCCESSFUL" | "MIXED" | "NOT_RATED";

const OUTCOME_OPTIONS: Array<{ value: OutcomeValue; emoji: string }> = [
  { value: "SUCCESSFUL", emoji: "✅" },
  { value: "UNSUCCESSFUL", emoji: "❌" },
  { value: "MIXED", emoji: "🤔" },
  { value: "NOT_RATED", emoji: "📝" },
];

const initialState: RecipeFormState = null;

export function CookedForm({ recipeId, today }: { recipeId: string; today: string }) {
  const [state, formAction, pending] = useActionState(addCookingAttemptAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const justSaved = state?.message === he.cooked.success;

  // Resetting the DOM form is an external-system effect; the success flag itself is
  // derived from the action state, so no extra state tracking is needed.
  useEffect(() => {
    if (!justSaved) return;
    formRef.current?.reset();
    requestOfflineSync();
  }, [justSaved]);

  const hasError = Boolean(state && !justSaved);

  return (
    <form ref={formRef} action={formAction} className="card flex flex-col gap-4 p-5">
      <input type="hidden" name="recipeId" value={recipeId} />

      <div>
        <h2 className="section-title">{he.cooked.title}</h2>
        <p className="hint">{he.cooked.subtitle}</p>
      </div>

      <fieldset>
        <legend className="label">{he.cooked.outcome}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {OUTCOME_OPTIONS.map((option, index) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-2 py-2 text-sm text-ink transition-colors has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent"
            >
              <input
                type="radio"
                name="outcome"
                value={option.value}
                defaultChecked={index === 0}
                className="sr-only"
              />
              <span aria-hidden="true">{option.emoji}</span>
              {he.outcome[option.value]}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="cookedAt">
            {he.cooked.date}
          </label>
          <input
            id="cookedAt"
            name="cookedAt"
            type="date"
            className="field"
            defaultValue={today}
          />
        </div>

        <div>
          <label className="label" htmlFor="rating">
            {he.cooked.rating}
          </label>
          <select id="rating" name="rating" className="field" defaultValue="">
            <option value="">{he.cooked.ratingNone}</option>
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>
                {"★".repeat(value)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="label" htmlFor="changesMade">
          {he.cooked.changes}
        </label>
        <textarea
          id="changesMade"
          name="changesMade"
          className="field min-h-16"
          placeholder={he.cooked.changesPlaceholder}
          maxLength={2000}
        />
      </div>

      <div>
        <label className="label" htmlFor="cookedNotes">
          {he.cooked.notes}
        </label>
        <textarea
          id="cookedNotes"
          name="notes"
          className="field min-h-16"
          placeholder={he.cooked.notesPlaceholder}
          maxLength={2000}
        />
      </div>

      {hasError ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state?.message}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.cooked.submitting : he.cooked.submit}
        </button>
        {justSaved ? (
          <span role="status" className={cn("chip bg-success-soft text-success")}>
            {he.cooked.success}
          </span>
        ) : null}
      </div>
    </form>
  );
}
