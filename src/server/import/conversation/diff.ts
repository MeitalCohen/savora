import type { RecipeFormValues } from "@/server/recipes/schema";

import type { RecipePatch, VersionDiff } from "./schemas";

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function ingredientKey(name: string): string {
  return normalize(name);
}

function stepKey(text: string): string {
  return normalize(text).replace(/[.!?]+$/g, "");
}

function lcsLength(a: string[], b: string[]): number {
  const previous = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      current[j] =
        a[i - 1] === b[j - 1]
          ? (previous[j - 1] ?? 0) + 1
          : Math.max(previous[j] ?? 0, current[j - 1] ?? 0);
    }
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j] ?? 0;
  }
  return previous[b.length] ?? 0;
}

export function diffVersions(before: RecipeFormValues, after: RecipeFormValues): VersionDiff {
  const beforeIngredients = new Map(
    before.ingredients.map((ingredient) => [ingredientKey(ingredient.name), ingredient]),
  );
  const afterIngredients = new Map(
    after.ingredients.map((ingredient) => [ingredientKey(ingredient.name), ingredient]),
  );

  const added = after.ingredients
    .filter((ingredient) => !beforeIngredients.has(ingredientKey(ingredient.name)))
    .map((ingredient) => ingredient.name);
  const removed = before.ingredients
    .filter((ingredient) => !afterIngredients.has(ingredientKey(ingredient.name)))
    .map((ingredient) => ingredient.name);

  const changed: VersionDiff["ingredients"]["changed"] = [];
  for (const [key, next] of afterIngredients) {
    const previous = beforeIngredients.get(key);
    if (!previous) continue;
    const fields: string[] = [];
    if (previous.quantity !== next.quantity) fields.push("quantity");
    if (previous.unit !== next.unit) fields.push("unit");
    if (previous.notes !== next.notes) fields.push("notes");
    if (previous.isOptional !== next.isOptional) fields.push("isOptional");
    if (fields.length > 0) changed.push({ name: next.name, fields });
  }

  const beforeSteps = before.steps.map((step) => stepKey(step.text));
  const afterSteps = after.steps.map((step) => stepKey(step.text));
  const commonSteps = lcsLength(beforeSteps, afterSteps);

  const metadata: string[] = [];
  const fields: Array<keyof RecipeFormValues> = [
    "servings",
    "prepTime",
    "cookTime",
    "totalTime",
    "difficulty",
  ];
  for (const field of fields) {
    if ((before[field] ?? "") !== (after[field] ?? "")) metadata.push(field);
  }

  return {
    title: {
      changed: before.title.trim() !== after.title.trim(),
      before: before.title,
      after: after.title,
    },
    ingredients: { added, removed, changed },
    steps: {
      added: after.steps.length - commonSteps,
      removed: before.steps.length - commonSteps,
    },
    metadata,
  };
}

const METADATA_LABELS: Record<string, string> = {
  servings: "מנות",
  prepTime: "זמן הכנה",
  cookTime: "זמן בישול",
  totalTime: "זמן כולל",
  difficulty: "רמת קושי",
  quantity: "כמות",
  unit: "יחידה",
  notes: "הערות",
  isOptional: "אופציונלי",
};

const FIELD_LABELS: Record<string, string> = {
  quantity: "כמות",
  unit: "יחידה",
  notes: "הערות",
  isOptional: "אופציונלי",
};

export function summarizeDiff(diff: VersionDiff): string[] {
  const summary: string[] = [];
  if (diff.title.changed) summary.push(`הכותרת שונתה: "${diff.title.before}" → "${diff.title.after}"`);
  if (diff.ingredients.added.length > 0) {
    summary.push(`נוספו מצרכים: ${diff.ingredients.added.join(", ")}`);
  }
  if (diff.ingredients.removed.length > 0) {
    summary.push(`הוסרו מצרכים: ${diff.ingredients.removed.join(", ")}`);
  }
  for (const change of diff.ingredients.changed) {
    const fields = change.fields.map((field) => FIELD_LABELS[field] ?? field).join(", ");
    summary.push(`שונה מצרך ${change.name} (${fields})`);
  }
  if (diff.steps.added > 0) summary.push(`נוספו ${diff.steps.added} שלבים`);
  if (diff.steps.removed > 0) summary.push(`הוסרו ${diff.steps.removed} שלבים`);
  if (diff.metadata.length > 0) {
    summary.push(`שונו שדות: ${diff.metadata.map((field) => METADATA_LABELS[field] ?? field).join(", ")}`);
  }
  return summary;
}

/** Apply accepted AI patches to a candidate version. Invalid indexes/names are ignored safely. */
export function applyPatches(values: RecipeFormValues, patches: RecipePatch[]): RecipeFormValues {
  const next: RecipeFormValues = {
    ...values,
    ingredients: values.ingredients.map((ingredient) => ({ ...ingredient })),
    steps: values.steps.map((step) => ({ ...step })),
  };

  for (const patch of patches) {
    switch (patch.op) {
      case "addIngredient":
        next.ingredients.push({ ...patch.ingredient });
        break;
      case "removeIngredient": {
        const key = ingredientKey(patch.name);
        next.ingredients = next.ingredients.filter((ingredient) => ingredientKey(ingredient.name) !== key);
        break;
      }
      case "replaceIngredient": {
        const key = ingredientKey(patch.name);
        const index = next.ingredients.findIndex((ingredient) => ingredientKey(ingredient.name) === key);
        if (index !== -1) next.ingredients[index] = { ...patch.with };
        break;
      }
      case "addStep": {
        const step = { ...patch.step };
        if (patch.after === undefined) {
          next.steps.push(step);
        } else {
          const index = Math.min(Math.max(patch.after + 1, 0), next.steps.length);
          next.steps.splice(index, 0, step);
        }
        break;
      }
      case "replaceStep": {
        if (patch.index < next.steps.length) next.steps[patch.index] = { ...patch.step };
        break;
      }
      case "removeStep": {
        if (patch.index < next.steps.length) next.steps.splice(patch.index, 1);
        break;
      }
      case "setNote": {
        const merged = next.notes.trim() === "" ? patch.note : `${next.notes}\n${patch.note}`;
        next.notes = merged.slice(0, 4000);
        break;
      }
      case "setDescription":
        next.description = patch.description;
        break;
      case "setServings":
        next.servings = patch.servings;
        break;
      case "setTimes": {
        if (patch.prepTime !== undefined) next.prepTime = patch.prepTime;
        if (patch.cookTime !== undefined) next.cookTime = patch.cookTime;
        if (patch.totalTime !== undefined) next.totalTime = patch.totalTime;
        break;
      }
    }
  }

  return next;
}
