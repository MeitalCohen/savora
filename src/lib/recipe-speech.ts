import { he } from "@/lib/i18n/he";
import { formatIngredientAmount } from "@/lib/quantity";

/** One spoken unit (an ingredient or a cooking step), ready for `speechSynthesis`. */
export type SpokenRecipeItem = { id: string; text: string };

/** The ingredient fields needed to build its spoken line. */
export type SpokenIngredientInput = {
  id: string;
  name: string;
  quantity: string | null;
  unit: string | null;
  originalQuantityText: string | null;
  notes: string | null;
  isOptional: boolean;
};

/** The step fields needed to build its spoken line. */
export type SpokenStepInput = {
  id: string;
  text: string;
  durationMinutes: number | null;
  temperatureValue: string | null;
  temperatureUnit: string | null;
  notes: string | null;
};

/**
 * Spoken ingredient lines, one utterance per ingredient: "{amount} {name}" plus the optional
 * marker and notes when present. Blank rows are skipped; nothing is ever invented.
 */
export function buildIngredientSpeechLines(
  ingredients: SpokenIngredientInput[],
): SpokenRecipeItem[] {
  return ingredients.flatMap((ingredient) => {
    const namePart = [
      formatIngredientAmount(ingredient.quantity, ingredient.originalQuantityText, ingredient.unit),
      ingredient.name,
    ]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(" ");
    const parts = [namePart];
    if (ingredient.isOptional) parts.push(he.common.optional);
    if (ingredient.notes?.trim()) parts.push(ingredient.notes.trim());
    const text = parts.filter(Boolean).join(", ");
    return text === "" ? [] : [{ id: ingredient.id, text }];
  });
}

/**
 * Spoken step lines, one utterance per step: the step text, followed by its duration /
 * temperature and notes when present, as separate sentences.
 */
export function buildStepSpeechLines(steps: SpokenStepInput[]): SpokenRecipeItem[] {
  return steps.flatMap((step) => {
    const parts: string[] = [step.text.trim()];
    if (step.durationMinutes !== null) {
      parts.push(he.recipe.voice.duration(step.durationMinutes));
    }
    if (step.temperatureValue !== null) {
      const unit = step.temperatureUnit?.trim();
      parts.push(`${step.temperatureValue}${unit ? ` ${unit}` : ""}`);
    }
    if (step.notes?.trim()) parts.push(step.notes.trim());
    const text = parts.filter(Boolean).join(". ");
    return text === "" ? [] : [{ id: step.id, text }];
  });
}

const SPEECH_LANGUAGE_BY_RECIPE_LANGUAGE: Record<string, string> = {
  he: "he-IL",
  en: "en-US",
};

/**
 * Maps the recipe's BCP-47-ish `language` to the tag used for `SpeechSynthesisUtterance.lang`.
 * Unknown languages pass through unchanged; an empty value falls back to Hebrew.
 */
export function speechLanguageTag(language: string): string {
  const normalized = language.trim().replace(/_/g, "-");
  if (normalized === "") return "he-IL";
  return SPEECH_LANGUAGE_BY_RECIPE_LANGUAGE[normalized.toLowerCase()] ?? normalized;
}

function normalizeLang(lang: string): string {
  return lang.trim().toLowerCase().replace(/_/g, "-");
}

/**
 * Voices matching the recipe language, exact tag first (he-IL before he). Returns an empty list
 * when the device exposes no voice for the language, so the UI can show the fallback hint.
 */
export function voicesForLanguage<T extends { lang: string }>(
  voices: T[],
  language: string,
): T[] {
  const target = normalizeLang(speechLanguageTag(language));
  const prefix = target.split("-")[0] ?? target;
  const sameLanguage = voices.filter((voice) => {
    const lang = normalizeLang(voice.lang);
    return lang === target || lang === prefix || lang.startsWith(`${prefix}-`);
  });
  return [
    ...sameLanguage.filter((voice) => normalizeLang(voice.lang) === target),
    ...sameLanguage.filter((voice) => normalizeLang(voice.lang) !== target),
  ];
}
