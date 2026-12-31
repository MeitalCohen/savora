"use client";

import Link from "next/link";
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";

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

import { TrashIcon } from "./confirm-action-button";
import { RecipeImagePicker } from "./recipe-image-picker";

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

/** Common kitchen units offered in the row; any other value lives in the "other" input. */
const UNIT_PRESETS = [
  "גרם",
  "ק״ג",
  "כוס",
  "כוסות",
  "כף",
  "כפית",
  "מ״ל",
  "ליטר",
  "יחידה",
  "יחידות",
  "פרוסה",
  "פרוסות",
  "חופן",
  "קורט",
  "שיני",
  "ענף",
];
const UNIT_CUSTOM = "__custom__";

/**
 * The form is split into three steps so editing never becomes one endless page:
 *   1. ingredients (plus the recipe name)
 *   2. preparation steps
 *   3. everything optional (image, details, timing, source)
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

type EntryMode = "detailed" | "freeText";

type DetailGroupKey = "image" | "basics" | "timing" | "source";

/** Free-text mode: one trimmed, non-empty line per ingredient or per preparation step. */
function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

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

function hasIngredientDetails(row: IngredientRow): boolean {
  return row.notes.trim() !== "" || row.isOptional || row.confidence !== "";
}

function hasStepDetails(row: StepRow): boolean {
  return row.durationMinutes.trim() !== "" || row.temperatureValue.trim() !== "" || row.notes.trim() !== "";
}

/** Short summary shown next to the collapsed "add time or temperature" link. */
function stepTimingSummary(row: StepRow): string {
  const parts: string[] = [];
  const minutes = row.durationMinutes.trim();
  if (minutes !== "") parts.push(he.form.minutesShort(minutes));

  const temperature = row.temperatureValue.trim();
  if (temperature !== "") {
    const unit = row.temperatureUnit.trim();
    parts.push(unit === "" ? `${temperature}°C` : unit.startsWith("°") ? `${temperature}${unit}` : `${temperature} ${unit}`);
  }

  return parts.join(" · ");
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
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [clientError, setClientError] = useState<string | null>(null);
  const [entryMode, setEntryMode] = useState<EntryMode>("detailed");
  const [freeIngredientsText, setFreeIngredientsText] = useState("");
  const [freeStepsText, setFreeStepsText] = useState("");
  const [openIngredientDetails, setOpenIngredientDetails] = useState<string | null>(null);
  const [stepDetailsOpen, setStepDetailsOpen] = useState<Record<string, boolean>>({});
  const [openGroups, setOpenGroups] = useState<Record<DetailGroupKey, boolean>>(() => ({
    image: Boolean(recipe?.imageUrl),
    basics: Boolean(recipe?.description || recipe?.difficulty || recipe?.notes),
    timing: Boolean(
      recipe?.prepTimeMinutes ||
        recipe?.cookTimeMinutes ||
        recipe?.totalTimeMinutes ||
        recipe?.servingsText ||
        recipe?.servings,
    ),
    source: Boolean(recipe?.sources[0]?.sourceUrl),
  }));
  const initialStatus: StatusValue =
    // Saving is the confirmation step: a draft that is saved becomes ready unless
    // the user explicitly chooses another status.
    recipe === undefined || recipe.status === "DRAFT" || recipe.status === "NEEDS_REVIEW"
      ? "READY"
      : recipe.status;
  const [status, setStatus] = useState<StatusValue>(initialStatus);

  // Free-text is a new-recipe shortcut: an existing structured recipe keeps its detailed fields
  // (quantities, units, per-step metadata) untouched.
  const isFreeText = entryMode === "freeText" && !isEdit;
  const payloadIngredients: IngredientRow[] = isFreeText
    ? splitLines(freeIngredientsText)
        .slice(0, 100)
        .map((line, index) => ({
          key: `free-ing-${index}`,
          name: line.slice(0, 200),
          quantity: "",
          unit: "",
          notes: "",
          isOptional: false,
          confidence: "",
        }))
    : ingredients;
  const payloadSteps: StepRow[] = isFreeText
    ? splitLines(freeStepsText)
        .slice(0, 100)
        .map((line, index) => ({
          key: `free-step-${index}`,
          text: line.slice(0, 2000),
          durationMinutes: "",
          temperatureValue: "",
          temperatureUnit: "",
          notes: "",
        }))
    : steps;

  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLInputElement>(null);
  const draftIntent = useRef(false);
  const categoryPanelId = useId();

  const [state, formAction, pending] = useActionState<RecipeFormState, FormData>(
    isEdit ? updateRecipeAction : createRecipeAction,
    null,
  );

  // The ingredient options popover is dismissed with Escape from anywhere on the page.
  useEffect(() => {
    if (!openIngredientDetails) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenIngredientDetails(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openIngredientDetails]);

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
    setOpenIngredientDetails(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    focusSoon(focusId);
  };

  const showIssue = (issue: ClientIssue) => {
    setStep(issue.step);
    setClientError(issue.message);
    setOpenIngredientDetails(null);
    if (issue.focusId === "newCategoryName") setCategoryOpen(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    focusSoon(issue.focusId);
  };

  const findTitleIssue = (): ClientIssue | null => {
    const title = titleRef.current?.value.trim() ?? "";
    if (title === "") {
      return { step: 0, message: he.validation.titleRequired, focusId: "title" };
    }
    return null;
  };

  /** Client-side pre-flight so a hidden step can never block the save silently. */
  const findIssue = (): ClientIssue | null => {
    const titleIssue = findTitleIssue();
    if (titleIssue) return titleIssue;

    if (!isFreeText) {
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
    }

    if (categoryChoice === NEW_CATEGORY_VALUE && newCategoryName.trim() === "") {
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
      showIssue(issue);
      return;
    }
    goTo(step + 1);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    const isDraft = draftIntent.current;
    draftIntent.current = false;

    // The status select stays controlled in React; a plain hidden input carries the value the
    // server action reads, so a quiet "save draft" click can force DRAFT at the last moment.
    if (statusRef.current) statusRef.current.value = isDraft ? "DRAFT" : status;

    if (isDraft) {
      const titleIssue = findTitleIssue();
      if (titleIssue) {
        event.preventDefault();
        showIssue(titleIssue);
        return;
      }
    } else {
      const issue = findIssue();
      if (issue) {
        event.preventDefault();
        showIssue(issue);
        return;
      }
    }

    // The save action redirects to the recipe page; refresh the offline copy as soon as
    // that navigation completes so the new/edited recipe is available without a connection.
    requestOfflineSyncAfterNavigation();
  };

  const handleSaveDraft = () => {
    if (pending) return;
    draftIntent.current = true;
    formRef.current?.requestSubmit();
  };

  // Enter inside a field must not jump ahead and submit a half-finished step. The primary
  // action on steps 1–2 is the "next" button, not the server save.
  const handleFormKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (step === LAST_STEP) return;
    if (!(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
  };

  const addIngredient = () => {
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
    ]);
  };

  const removeIngredient = (index: number) => {
    setIngredients((rows) => (rows.length <= 1 ? rows : rows.filter((_, i) => i !== index)));
    setOpenIngredientDetails(null);
  };

  const addStep = () => {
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
    ]);
  };

  const removeStep = (index: number) => {
    setSteps((rows) => (rows.length <= 1 ? rows : rows.filter((_, i) => i !== index)));
  };

  const selectedCategory = categories.find((category) => category.id === categoryChoice);
  const categorySummary =
    categoryChoice === NEW_CATEGORY_VALUE
      ? newCategoryName.trim() || he.form.newCategoryOption
      : selectedCategory
        ? (selectedCategory.label ?? selectedCategory.name)
        : null;

  const serverIssueStep =
    state && state.issues.length > 0 ? stepForPath(state.issues[0].path) : null;

  const basicsFilled = Boolean(recipe?.description || recipe?.difficulty || recipe?.notes);
  const timingFilled = Boolean(
    recipe?.prepTimeMinutes ||
      recipe?.cookTimeMinutes ||
      recipe?.totalTimeMinutes ||
      recipe?.servingsText ||
      recipe?.servings,
  );
  const sourceFilled = Boolean(recipe?.sources[0]?.sourceUrl);

  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      onSubmit={handleSubmit}
      onKeyDown={handleFormKeyDown}
      className="flex flex-col gap-5"
    >
      {recipe ? <input type="hidden" name="id" value={recipe.id} /> : null}
      <input type="hidden" name="language" value={recipe?.language ?? "he"} />
      <input type="hidden" name="ingredients" value={JSON.stringify(toIngredientsPayload(payloadIngredients))} />
      <input type="hidden" name="steps" value={JSON.stringify(toStepsPayload(payloadSteps))} />
      <input ref={statusRef} type="hidden" name="status" defaultValue={initialStatus} />

      {/* Thin progress line with numbered dots: one glance answers "where am I?". */}
      <ol className="relative mx-auto flex w-full max-w-3xl items-start" aria-label={he.form.stepsNavAria}>
        <span
          aria-hidden="true"
          className="absolute top-5 start-[16.6667%] end-[16.6667%] h-px bg-line"
        />
        {STEP_KEYS.map((key, index) => {
          const done = index < step;
          const active = index === step;

          return (
            <li key={key} className="relative z-10 flex flex-1 justify-center">
              <button
                type="button"
                onClick={() => goTo(index)}
                aria-current={active ? "step" : undefined}
                className="group flex flex-col items-center gap-2 rounded-xl px-2 py-1 text-center"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium transition-colors",
                    active
                      ? "border-accent bg-accent font-semibold text-on-accent"
                      : done
                        ? "border-accent/50 bg-accent-soft text-accent"
                        : "border-line bg-surface text-muted group-hover:border-accent group-hover:text-accent",
                  )}
                >
                  {index + 1}
                </span>
                <span
                  className={cn(
                    "text-xs leading-tight transition-colors sm:text-sm",
                    active
                      ? "font-semibold text-ink"
                      : "text-muted group-hover:text-ink",
                  )}
                >
                  {STEP_LABELS[key]}
                </span>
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

      {/* Step 1 — name + folder + ingredients */}
      <section hidden={step !== 0} className="card flex flex-col gap-4 p-5">
        <div>
          <label className="label font-semibold" htmlFor="title">
            {he.fields.title}
          </label>
          <input
            ref={titleRef}
            id="title"
            name="title"
            className="field-soft"
            defaultValue={recipe?.title ?? ""}
            placeholder={he.fields.titlePlaceholder}
            required
            maxLength={200}
          />
        </div>

        <div>
          <button
            type="button"
            aria-expanded={categoryOpen}
            aria-controls={categoryPanelId}
            onClick={() => setCategoryOpen((value) => !value)}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-start text-sm font-medium text-ink transition-colors hover:bg-paper"
          >
            <span className="truncate">
              {categorySummary ? he.form.folderSummary(categorySummary) : he.form.folderDetails}
            </span>
            <ChevronDownIcon
              className={cn(
                "size-4 shrink-0 text-muted transition-transform",
                categoryOpen && "rotate-180",
              )}
            />
          </button>

          <div id={categoryPanelId} hidden={!categoryOpen} className="mt-3 flex flex-col gap-3">
            <div>
              <label className="label" htmlFor="categoryId">
                {he.fields.category}
              </label>
              <select
                id="categoryId"
                className="field-soft"
                value={categoryChoice}
                onChange={(event) => setCategoryChoice(event.target.value)}
              >
                <option value="">{he.fields.noCategory}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label ?? category.name}
                  </option>
                ))}
                <option value={NEW_CATEGORY_VALUE}>{he.form.newCategoryOption}</option>
              </select>
            </div>

            {categoryChoice === NEW_CATEGORY_VALUE ? (
              <div>
                <label className="label text-xs" htmlFor="newCategoryName">
                  {he.form.newCategoryNameLabel}
                </label>
                <input
                  id="newCategoryName"
                  className="field-soft"
                  value={newCategoryName}
                  onChange={(event) => setNewCategoryName(event.target.value)}
                  placeholder={he.form.newCategoryNamePlaceholder}
                  maxLength={60}
                />
              </div>
            ) : null}

            <p className="hint">{he.form.categoryHint}</p>
          </div>

          <input type="hidden" name="categoryId" value={categoryChoice} />
          <input type="hidden" name="newCategoryName" value={newCategoryName} />
        </div>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-title">{he.form.ingredients}</h2>
            {!isEdit ? (
              <button
                type="button"
                onClick={() => setEntryMode(isFreeText ? "detailed" : "freeText")}
                className="inline-flex min-h-9 items-center rounded-lg px-1 text-xs font-medium text-muted underline decoration-line underline-offset-2 transition-colors hover:text-accent"
              >
                {isFreeText ? he.form.entryDetailed : he.form.entryFreeText}
              </button>
            ) : null}
          </div>

          {isFreeText ? (
            <div className="flex flex-col gap-2">
              <p className="hint mt-0">{he.form.freeTextHint}</p>
              <textarea
                id="free-ingredients"
                className="field-soft min-h-40"
                value={freeIngredientsText}
                onChange={(event) => setFreeIngredientsText(event.target.value)}
                placeholder={he.form.freeIngredientsPlaceholder}
                maxLength={20_000}
              />
              <p className="hint">{he.form.freeIngredientsHint}</p>
            </div>
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                {ingredients.map((ingredient, index) => {
                  const detailsOpen = openIngredientDetails === ingredient.key;
                  const hasDetails = hasIngredientDetails(ingredient);
                  const detailsId = `ingredient-details-${index}`;

                  return (
                    <li
                      key={ingredient.key}
                      className="relative rounded-2xl border border-line/70 bg-surface p-1.5"
                    >
                      <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_6.5rem_6.5rem_auto] sm:items-center">
                        <input
                          id={`ingredient-name-${index}`}
                          className="field-soft"
                          value={ingredient.name}
                          onChange={(event) => updateIngredient(index, { name: event.target.value })}
                          placeholder={he.fields.ingredientNamePlaceholder}
                          aria-label={he.fields.ingredientName}
                          maxLength={200}
                        />

                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5 sm:contents">
                          <input
                            id={`ingredient-quantity-${index}`}
                            className="field-soft"
                            value={ingredient.quantity}
                            onChange={(event) => updateIngredient(index, { quantity: event.target.value })}
                            placeholder={he.fields.quantity}
                            aria-label={he.fields.quantity}
                            maxLength={50}
                          />

                          <UnitField
                            id={`ingredient-unit-${index}`}
                            value={ingredient.unit}
                            ariaLabel={he.fields.unit}
                            onChange={(unit) => updateIngredient(index, { unit })}
                          />

                          <div className="flex items-center rounded-xl border border-line/70 bg-surface p-0.5">
                            <button
                              type="button"
                              aria-label={he.form.removeIngredient}
                              title={he.form.removeIngredient}
                              disabled={ingredients.length <= 1}
                              onClick={() => removeIngredient(index)}
                              className="flex size-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <TrashIcon className="size-[18px]" />
                            </button>
                            <button
                              type="button"
                              aria-label={he.form.ingredientMore}
                              title={he.form.ingredientMore}
                              aria-expanded={detailsOpen}
                              aria-controls={detailsId}
                              onClick={() =>
                                setOpenIngredientDetails(detailsOpen ? null : ingredient.key)
                              }
                              className="relative flex size-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-ink"
                            >
                              <DotsIcon className="size-5" />
                              {hasDetails ? (
                                <span
                                  aria-hidden="true"
                                  className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-accent"
                                />
                              ) : null}
                            </button>
                          </div>
                        </div>
                      </div>

                      {detailsOpen ? (
                        <>
                          <div
                            aria-hidden="true"
                            className="fixed inset-0 z-20"
                            onClick={() => setOpenIngredientDetails(null)}
                          />
                          <div
                            id={detailsId}
                            role="group"
                            aria-label={he.form.ingredientDetails}
                            className="absolute end-0 top-full z-30 mt-1 flex w-[min(20rem,calc(100vw-3rem))] flex-col gap-3 rounded-2xl border border-line bg-surface p-3 shadow-lg"
                          >
                            <label className="flex items-center gap-2 text-sm text-ink">
                              <input
                                type="checkbox"
                                className="size-4 accent-accent"
                                checked={ingredient.isOptional}
                                onChange={(event) =>
                                  updateIngredient(index, { isOptional: event.target.checked })
                                }
                              />
                              {he.form.optional}
                            </label>

                            <div>
                              <label className="label text-xs" htmlFor={`ingredient-notes-${index}`}>
                                {he.fields.ingredientNotes}
                              </label>
                              <input
                                id={`ingredient-notes-${index}`}
                                className="field-soft"
                                value={ingredient.notes}
                                onChange={(event) =>
                                  updateIngredient(index, { notes: event.target.value })
                                }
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
                                className="field-soft"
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
                          </div>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>

              <button
                type="button"
                onClick={addIngredient}
                className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-lg px-1 text-sm font-medium text-accent transition-colors hover:text-accent-strong"
              >
                <PlusIcon className="size-4" />
                {he.form.addIngredient}
              </button>
            </>
          )}
        </div>
      </section>

      {/* Step 2 — preparation steps */}
      <section hidden={step !== 1} className="card flex flex-col gap-3 p-5">
        <h2 className="section-title">{he.form.steps}</h2>

        {isFreeText ? (
          <div className="flex flex-col gap-2">
            <p className="hint mt-0">{he.form.freeTextHint}</p>
            <textarea
              id="free-steps"
              className="field-soft min-h-48"
              value={freeStepsText}
              onChange={(event) => setFreeStepsText(event.target.value)}
              placeholder={he.form.freeStepsPlaceholder}
              maxLength={20_000}
            />
            <p className="hint">{he.form.freeStepsHint}</p>
          </div>
        ) : (
          <>
            <ol className="flex flex-col gap-3">
              {steps.map((stepRow, index) => {
                const detailsOpen = stepDetailsOpen[stepRow.key] ?? hasStepDetails(stepRow);
                const summary = stepTimingSummary(stepRow);
                const detailsId = `step-details-${index}`;

                return (
                  <li key={stepRow.key} className="rounded-2xl border border-line/70 bg-surface p-1.5">
                    <div className="flex items-start gap-1.5">
                      <span
                        aria-hidden="true"
                        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-sm font-semibold text-accent"
                      >
                        {index + 1}
                      </span>

                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <textarea
                          id={`step-text-${index}`}
                          aria-label={he.fields.stepText}
                          className="field-soft min-h-24"
                          value={stepRow.text}
                          onChange={(event) => updateStep(index, { text: event.target.value })}
                          placeholder={he.fields.stepTextPlaceholder}
                          maxLength={2000}
                        />

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-expanded={detailsOpen}
                            aria-controls={detailsId}
                            onClick={() =>
                              setStepDetailsOpen((current) => ({
                                ...current,
                                [stepRow.key]: !detailsOpen,
                              }))
                            }
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-xs font-medium text-accent transition-colors hover:text-accent-strong"
                          >
                            <ChevronDownIcon
                              className={cn(
                                "size-3.5 transition-transform",
                                detailsOpen && "rotate-180",
                              )}
                            />
                            {detailsOpen
                              ? he.form.hideTimeOrTemperature
                              : he.form.addTimeOrTemperature}
                          </button>

                          {!detailsOpen && summary !== "" ? (
                            <span className="text-xs text-muted">{summary}</span>
                          ) : null}

                          <button
                            type="button"
                            aria-label={he.form.removeStep}
                            title={he.form.removeStep}
                            disabled={steps.length <= 1}
                            onClick={() => removeStep(index)}
                            className="ms-auto flex size-10 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <TrashIcon className="size-4" />
                          </button>
                        </div>

                        <div
                          id={detailsId}
                          hidden={!detailsOpen}
                          className="grid gap-2 rounded-xl bg-paper/60 p-2 sm:grid-cols-3"
                        >
                          <div>
                            <label className="label text-xs" htmlFor={`step-duration-${index}`}>
                              {he.fields.durationMinutes}
                            </label>
                            <input
                              id={`step-duration-${index}`}
                              type="number"
                              min={0}
                              step={1}
                              className="field-soft bg-surface"
                              value={stepRow.durationMinutes}
                              onChange={(event) =>
                                updateStep(index, { durationMinutes: event.target.value })
                              }
                            />
                          </div>
                          <div>
                            <label className="label text-xs" htmlFor={`step-temp-${index}`}>
                              {he.fields.temperature}
                            </label>
                            <input
                              id={`step-temp-${index}`}
                              className="field-soft bg-surface"
                              value={stepRow.temperatureValue}
                              onChange={(event) =>
                                updateStep(index, { temperatureValue: event.target.value })
                              }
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
                              className="field-soft bg-surface"
                              value={stepRow.temperatureUnit}
                              onChange={(event) =>
                                updateStep(index, { temperatureUnit: event.target.value })
                              }
                              placeholder="°C"
                              maxLength={10}
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="label text-xs" htmlFor={`step-notes-${index}`}>
                              {he.fields.ingredientNotes}
                            </label>
                            <input
                              id={`step-notes-${index}`}
                              className="field-soft bg-surface"
                              value={stepRow.notes}
                              onChange={(event) => updateStep(index, { notes: event.target.value })}
                              maxLength={500}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            <button
              type="button"
              onClick={addStep}
              className="inline-flex min-h-10 items-center gap-1.5 self-start rounded-lg px-1 text-sm font-medium text-accent transition-colors hover:text-accent-strong"
            >
              <PlusIcon className="size-4" />
              {he.form.addStep}
            </button>
          </>
        )}
      </section>

      {/* Step 3 — everything optional, grouped behind quiet expandable rows */}
      <div hidden={step !== 2} className="flex flex-col gap-4">
        <p className="hint mt-0">{he.form.detailsHint}</p>

        <section className="card flex flex-col p-2">
          <DetailGroup
            id="recipe-details-image"
            title={he.form.imageTitle}
            filled={Boolean(recipe?.imageUrl)}
            open={openGroups.image}
            onToggle={() => setOpenGroups((current) => ({ ...current, image: !current.image }))}
          >
            <RecipeImagePicker initialImageUrl={recipe?.imageUrl ?? null} />
          </DetailGroup>

          <DetailGroup
            id="recipe-details-basics"
            title={he.form.basics}
            filled={basicsFilled}
            open={openGroups.basics}
            onToggle={() => setOpenGroups((current) => ({ ...current, basics: !current.basics }))}
          >
            <div>
              <label className="label" htmlFor="description">
                {he.fields.description}
              </label>
              <textarea
                id="description"
                name="description"
                className="field-soft min-h-20"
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
                  className="field-soft"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as StatusValue)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {he.status[option]}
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
                  className="field-soft"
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
                className="field-soft min-h-20"
                defaultValue={recipe?.notes ?? ""}
                placeholder={he.fields.notesPlaceholder}
                maxLength={4000}
              />
            </div>
          </DetailGroup>

          <DetailGroup
            id="recipe-details-timing"
            title={he.form.timing}
            filled={timingFilled}
            open={openGroups.timing}
            onToggle={() => setOpenGroups((current) => ({ ...current, timing: !current.timing }))}
          >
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
                  className="field-soft"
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
                  className="field-soft"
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
                  className="field-soft"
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
                className="field-soft"
                defaultValue={recipe?.servingsText ?? recipe?.servings ?? ""}
                placeholder="4"
                maxLength={30}
              />
              <p className="hint">{he.form.servingsHint}</p>
            </div>
          </DetailGroup>

          <DetailGroup
            id="recipe-details-source"
            title={he.form.source}
            filled={sourceFilled}
            open={openGroups.source}
            onToggle={() => setOpenGroups((current) => ({ ...current, source: !current.source }))}
          >
            <div>
              <label className="label" htmlFor="sourceUrl">
                {he.fields.sourceUrl}
              </label>
              <input
                id="sourceUrl"
                name="sourceUrl"
                type="url"
                dir="ltr"
                className="field-soft text-start"
                defaultValue={recipe?.sources[0]?.sourceUrl ?? ""}
                placeholder={he.fields.sourceUrlPlaceholder}
                maxLength={2000}
              />
              <p className="hint">{he.form.sourceHint}</p>
            </div>
          </DetailGroup>
        </section>
      </div>

      {/* One primary action per screen; saving a draft stays a quiet link. */}
      <div className="sticky bottom-3 z-10 rounded-2xl border border-line bg-surface/95 px-2 py-2 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-1.5">
          {step > 0 ? (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => goTo(step - 1)}
              disabled={pending}
            >
              {he.form.back}
            </button>
          ) : null}

          <div className="ms-auto flex flex-wrap items-center gap-1.5">
            <Link href={recipe ? `/recipes/${recipe.id}` : "/"} className="btn-ghost">
              {he.form.cancel}
            </Link>

            {!isEdit ? (
              <button
                type="button"
                className="btn-ghost"
                onClick={handleSaveDraft}
                disabled={pending}
              >
                {he.form.saveDraft}
              </button>
            ) : null}

            {step < LAST_STEP ? (
              <button
                key="next"
                type="button"
                className="btn-primary px-6"
                onClick={handleNext}
                disabled={pending}
              >
                {he.form.next}
              </button>
            ) : (
              <button key="save" type="submit" className="btn-primary px-6" disabled={pending}>
                {pending ? he.form.saving : he.form.save}
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}

/**
 * Quantity/unit pair helper: common units are a compact select; "אחר…" swaps in a free-text
 * input so recipes with an unusual unit keep working exactly as before.
 */
function UnitField({
  id,
  value,
  ariaLabel,
  onChange,
}: {
  id: string;
  value: string;
  ariaLabel: string;
  onChange: (value: string) => void;
}) {
  const [custom, setCustom] = useState(value !== "" && !UNIT_PRESETS.includes(value));

  if (custom) {
    return (
      <div className="relative min-w-0">
        <input
          id={id}
          className="field-soft pe-9"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={he.fields.unit}
          aria-label={ariaLabel}
          maxLength={50}
        />
        <button
          type="button"
          aria-label={he.form.unitChooseAria}
          title={he.form.unitChooseAria}
          onClick={() => {
            setCustom(false);
            onChange("");
          }}
          className="absolute end-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-ink"
        >
          <ChevronDownIcon className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative min-w-0">
      <select
        id={id}
        className={cn("field-soft appearance-none pe-8", value === "" && "text-muted")}
        value={value}
        aria-label={ariaLabel}
        onChange={(event) => {
          if (event.target.value === UNIT_CUSTOM) {
            setCustom(true);
            onChange("");
            return;
          }
          onChange(event.target.value);
        }}
      >
        <option value="">{he.fields.unit}</option>
        {UNIT_PRESETS.map((unit) => (
          <option key={unit} value={unit}>
            {unit}
          </option>
        ))}
        <option value={UNIT_CUSTOM}>{he.form.unitCustom}</option>
      </select>
      <ChevronDownIcon className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
    </div>
  );
}

/** One quiet expandable row for the optional extras on the last step. */
function DetailGroup({
  id,
  title,
  filled,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  filled?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-line last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-start transition-colors hover:bg-paper"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-ink">{title}</span>
          {filled ? (
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />
          ) : null}
        </span>
        <ChevronDownIcon
          className={cn(
            "size-4 shrink-0 text-muted transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      <div id={id} hidden={!open} className="flex flex-col gap-3 px-3 pb-4">
        {children}
      </div>
    </div>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function DotsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="5" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="19" r="1.6" />
    </svg>
  );
}
