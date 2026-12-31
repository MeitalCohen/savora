import * as cheerio from "cheerio";

import type { RecipeFormValues } from "@/server/recipes/schema";

import { parseIngredientLine } from "./ingredient-line";
import { firstText, parseIsoDurationToMinutes, type JsonLdRecipe } from "./jsonld";

/**
 * Maps Schema.org Recipe data onto the same form values a human fills in.
 *
 * Nothing here invents content: absent fields stay empty (which the recipe page then reports
 * as "missing information"), and instruction/section text is preserved rather than rewritten.
 * Drafts are created as NEEDS_REVIEW so the user confirms the import.
 */

export type DraftBuild = {
  values: RecipeFormValues;
  author: string | null;
  warnings: string[];
  counts: { ingredients: number; steps: number };
};

export function buildDraftValues(input: {
  recipe: JsonLdRecipe;
  pageTitle: string | null;
  pageUrl: string;
  htmlLang: string | null;
}): DraftBuild | null {
  const title = stripHtml(firstText(input.recipe.name) ?? input.pageTitle ?? "");
  if (title === "") return null;

  const ingredients = toIngredients(input.recipe.recipeIngredient);
  const steps = flattenInstructions(input.recipe.recipeInstructions);

  const warnings: string[] = [];
  if (ingredients.length === 0) warnings.push("no_ingredients");
  if (steps.length === 0) warnings.push("no_instructions");
  if (
    parseIsoDurationToMinutes(input.recipe.prepTime) === null &&
    parseIsoDurationToMinutes(input.recipe.cookTime) === null &&
    parseIsoDurationToMinutes(input.recipe.totalTime) === null
  ) {
    warnings.push("no_times");
  }

  return {
    values: {
      title,
      description: stripHtml(firstText(input.recipe.description) ?? ""),
      status: "NEEDS_REVIEW",
      language: normalizeLanguage(input.recipe.inLanguage, input.htmlLang),
      prepTime: minutesToField(parseIsoDurationToMinutes(input.recipe.prepTime)),
      cookTime: minutesToField(parseIsoDurationToMinutes(input.recipe.cookTime)),
      totalTime: minutesToField(parseIsoDurationToMinutes(input.recipe.totalTime)),
      servings: extractServings(input.recipe.recipeYield) ?? "",
      difficulty: "",
      notes: "",
      sourceUrl: input.pageUrl,
      imageData: "",
      removeImage: false,
      categoryId: "",
      newCategoryName: "",
      ingredients,
      steps,
    },
    author: stripHtml(firstText(input.recipe.author) ?? "") || null,
    warnings,
    counts: { ingredients: ingredients.length, steps: steps.length },
  };
}

function minutesToField(minutes: number | null): string {
  return minutes === null ? "" : String(minutes);
}

function toIngredients(raw: JsonLdRecipe["recipeIngredient"]): RecipeFormValues["ingredients"] {
  const lines = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];

  return lines
    .map((line) => stripHtml(String(line ?? "")))
    .filter((line) => line !== "")
    .slice(0, 100)
    .map((line) => {
      const parsed = parseIngredientLine(line);
      return {
        name: parsed.name,
        quantity: parsed.quantity ?? "",
        unit: parsed.unit ?? "",
        notes: parsed.notes ?? "",
        isOptional: /אופציונלי|optional|רשות/i.test(line),
        confidence: parsed.confidence,
      };
    })
    .filter((ingredient) => ingredient.name !== "");
}

/**
 * Flattens `recipeInstructions`, which may be a string, a list of HowToStep, or nested
 * HowToSection blocks. A section name is kept as the step's note instead of being merged into
 * the instruction text.
 */
export function flattenInstructions(raw: unknown): RecipeFormValues["steps"] {
  const steps: RecipeFormValues["steps"] = [];

  const walk = (value: unknown, sectionName: string | null, depth: number): void => {
    if (value === null || value === undefined || depth > 5 || steps.length >= 100) return;

    if (typeof value === "string") {
      push(stripHtml(value), sectionName);
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry, sectionName, depth + 1);
      return;
    }
    if (typeof value !== "object") return;

    const node = value as Record<string, unknown>;
    const type = String(node["@type"] ?? "").toLowerCase();
    const name = stripHtml(firstText(node["name"]) ?? "") || sectionName;
    const text = stripHtml(firstText(node["text"]) ?? firstText(node["description"]) ?? "");

    const isSection = type.includes("howtosection") || (Array.isArray(node.itemListElement) && text === "");

    if (isSection) {
      walk(node.itemListElement ?? [], name, depth + 1);
      if (text !== "") push(text, sectionName);
      return;
    }

    if (text !== "") push(text, sectionName);

    if (Array.isArray(node.itemListElement)) {
      walk(node.itemListElement, sectionName, depth + 1);
    }
  };

  const push = (text: string, sectionName: string | null): void => {
    if (text === "" || steps.length >= 100) return;
    steps.push({
      text,
      durationMinutes: "",
      temperatureValue: "",
      temperatureUnit: "",
      notes: sectionName ?? "",
    });
  };

  walk(raw, null, 0);
  return steps;
}

/** "8 servings" | ["8"] | 8 | "4-6" -> the number-ish part, kept verbatim; null if absent. */
export function extractServings(raw: JsonLdRecipe["recipeYield"]): string | null {
  const candidate = Array.isArray(raw) ? raw.find((entry) => entry !== null && entry !== undefined) : raw;
  if (candidate === null || candidate === undefined) return null;

  if (typeof candidate === "number" && Number.isFinite(candidate)) return String(candidate);

  const text = stripHtml(String(candidate));
  const match = text.match(/\d+(?:[.,]\d+)?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?)?/);
  return match ? match[0].replace(/\s+/g, "") : null;
}

/** Language names that JSON-LD publishers use instead of BCP-47 tags. */
const LANGUAGE_NAME_TO_CODE: Record<string, string> = {
  hebrew: "he",
  english: "en",
  arabic: "ar",
  russian: "ru",
  french: "fr",
  spanish: "es",
  italian: "it",
  german: "de",
  yiddish: "yi",
};

/** "he-IL" | ["en"] | { name: "Hebrew" } | null -> a short lowercase tag, defaulting to Hebrew. */
export function normalizeLanguage(inLanguage: unknown, htmlLang: string | null): string {
  const fromJsonLd = firstText(inLanguage, ["alternateName", "name"]);
  const raw = (fromJsonLd ?? htmlLang ?? "").trim().toLowerCase();
  if (raw === "") return "he";

  const primary = raw.split(/[-_]/)[0].replace(/[^a-z]/g, "");
  if (LANGUAGE_NAME_TO_CODE[primary]) return LANGUAGE_NAME_TO_CODE[primary];
  if (primary.length === 2 || primary.length === 3) return primary;
  return "he";
}

export function stripHtml(value: string): string {
  if (value === "") return "";
  if (!value.includes("<")) return value.replace(/\s+/g, " ").trim();
  return cheerio.load(value).text().replace(/\s+/g, " ").trim();
}

/** Picks the first usable URL out of a Schema.org `image` value (string / array / ImageObject). */
function imageValueToUrl(value: unknown, depth = 0): string | null {
  if (value === null || value === undefined || depth > 4) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = imageValueToUrl(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === "object") {
    const node = value as Record<string, unknown>;
    for (const key of ["url", "contentUrl", "thumbnailUrl", "@id"]) {
      const found = imageValueToUrl(node[key], depth + 1);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Finds the dish photo a recipe page declares: Schema.org `image` first, then the social-card
 * `og:image` / `twitter:image` meta tags. Returns an absolute http(s) URL or null; relative
 * paths are resolved against the page. The pipeline fetches it best-effort through the same
 * SSRF-safe fetcher and simply omits the picture when the download fails.
 */
export function extractRecipeImageUrl(input: {
  html: string;
  recipe: JsonLdRecipe | null;
  pageUrl: string;
}): string | null {
  const fromJsonLd = imageValueToUrl(input.recipe?.image);
  const $ = cheerio.load(input.html);
  const fromMeta = [
    $('meta[property="og:image:secure_url"]').first().attr("content"),
    $('meta[property="og:image"]').first().attr("content"),
    $('meta[name="twitter:image"]').first().attr("content"),
    $('meta[name="twitter:image:src"]').first().attr("content"),
  ]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .find((value) => value !== "");

  const candidate = fromJsonLd ?? fromMeta ?? null;
  if (!candidate) return null;

  try {
    const resolved = new URL(candidate, input.pageUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
    return resolved.toString();
  } catch {
    return null;
  }
}
