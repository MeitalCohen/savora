import * as cheerio from "cheerio";

/**
 * Deterministic Schema.org `Recipe` extraction from JSON-LD.
 *
 * This is the first choice in the pipeline because it is exact: the site itself declares
 * these values, so no interpretation (and no model) is involved. Handles the shapes that
 * appear in the wild: a single object, an array, `@graph`, nested `@graph`, arrays of types
 * (`["Recipe","NewsArticle"]`), and full schema URLs.
 */

export type JsonLdRecipe = {
  name?: string;
  description?: string;
  recipeYield?: string | number | Array<string | number>;
  prepTime?: string;
  cookTime?: string;
  totalTime?: string;
  recipeIngredient?: string | string[];
  recipeInstructions?: unknown;
  inLanguage?: unknown;
  author?: unknown;
  image?: unknown;
};

export type JsonLdExtraction = {
  recipe: JsonLdRecipe | null;
  scriptCount: number;
  recipeNodeCount: number;
};

type JsonObject = Record<string, unknown>;

export function extractRecipeJsonLd(html: string): JsonLdExtraction {
  const $ = cheerio.load(html);
  const scripts = $('script[type="application/ld+json"]');
  const nodes: JsonObject[] = [];

  scripts.each((_index, element) => {
    const raw = $(element).contents().text().trim();
    if (raw === "") return;

    const parsed = parseJsonLd(raw);
    if (parsed !== undefined) collectNodes(parsed, nodes, 0);
  });

  const recipes = nodes.filter(isRecipeNode);
  return {
    recipe: recipes.length > 0 ? (recipes[0] as JsonLdRecipe) : null,
    scriptCount: scripts.length,
    recipeNodeCount: recipes.length,
  };
}

function parseJsonLd(raw: string): unknown {
  const candidates = [raw, raw.replace(/;\s*$/, "")];

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // Try the next variant; another script tag may still be valid.
    }
  }
  return undefined;
}

function collectNodes(value: unknown, out: JsonObject[], depth: number): void {
  if (depth > 6 || value === null) return;

  if (Array.isArray(value)) {
    for (const entry of value) collectNodes(entry, out, depth + 1);
    return;
  }
  if (typeof value !== "object") return;

  const node = value as JsonObject;
  out.push(node);

  const graph = node["@graph"];
  if (graph !== undefined) collectNodes(graph, out, depth + 1);

  // Some sites nest the graph under `mainEntity`.
  const mainEntity = node["mainEntity"];
  if (mainEntity !== undefined) collectNodes(mainEntity, out, depth + 1);
}

function isRecipeNode(node: JsonObject): boolean {
  const types = node["@type"];
  const list = Array.isArray(types) ? types : [types];

  return list.some((type) => {
    if (typeof type !== "string") return false;
    const normalized = type.trim().toLowerCase().replace(/^https?:\/\/schema\.org\//, "");
    return normalized === "recipe";
  });
}

/** ISO 8601 duration ("PT1H20M", "P1DT30M") to minutes; null when absent/unparseable. */
export function parseIsoDurationToMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;

  const match = value
    .trim()
    .match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!match) return null;

  const [, days, hours, minutes, seconds] = match;
  if (!days && !hours && !minutes && !seconds) return null;

  const total =
    Number(days ?? 0) * 1440 +
    Number(hours ?? 0) * 60 +
    Number(minutes ?? 0) +
    Math.round(Number(seconds ?? 0) / 60);

  return total > 0 ? total : null;
}

/** First string value of a JSON-LD property that may be a string, array, or object. */
export function firstText(value: unknown, keys: string[] = ["name", "text"]): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number") return String(value);

  if (Array.isArray(value)) {
    for (const entry of value) {
      const text = firstText(entry, keys);
      if (text) return text;
    }
    return null;
  }

  if (value && typeof value === "object") {
    const node = value as JsonObject;
    for (const key of keys) {
      const text = firstText(node[key], keys);
      if (text) return text;
    }
  }
  return null;
}
