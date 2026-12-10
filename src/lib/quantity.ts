/**
 * Deterministic quantity parsing.
 *
 * Principle: never invent a number. If the text is an unambiguous quantity we keep a
 * numeric value (and keep the raw text only when it differs, e.g. "1/2"). Anything
 * ambiguous ("חופן", "2-3", "לפי הטעם") is stored verbatim with `quantity = null`.
 */

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 0.5,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 0.25,
  "¾": 0.75,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
};

export type ParsedQuantity = {
  /** Numeric value when unambiguous, otherwise null. */
  quantity: number | null;
  /** Original wording, preserved whenever it is not a plain decimal number. */
  originalQuantityText: string | null;
};

export function parseQuantity(raw: string | null | undefined): ParsedQuantity {
  const text = (raw ?? "").trim();
  if (!text) return { quantity: null, originalQuantityText: null };

  const normalized = normalizeFractionGlyphs(text);
  const numeric = toNumber(normalized);

  if (numeric === null) {
    return { quantity: null, originalQuantityText: text };
  }

  // Keep the raw wording only if it carries information the number does not: "1/2",
  // "1 1/2" and the ½ glyph all stay verbatim; a plain "2" or "1,5" does not.
  const isPlainDecimal = /^\d+(?:[.,]\d+)?$/.test(text);
  return {
    quantity: numeric,
    originalQuantityText: isPlainDecimal ? null : text,
  };
}

function normalizeFractionGlyphs(text: string): string {
  let result = text;
  for (const [glyph, value] of Object.entries(UNICODE_FRACTIONS)) {
    if (result.includes(glyph)) result = result.split(glyph).join(` ${value} `);
  }
  // Collapse the extra spaces introduced above without touching inner wording.
  return result.replace(/\s+/g, " ").trim();
}

/** Accepts "2", "1,5", "1.5", "1/2", "3/4", "1 1/2". Returns null for anything else. */
function toNumber(text: string): number | null {
  const cleaned = text.replace(",", ".").trim();

  const mixed = cleaned.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const numerator = Number(mixed[2]);
    const denominator = Number(mixed[3]);
    if (denominator === 0) return null;
    return round(whole + numerator / denominator);
  }

  const fraction = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const numerator = Number(fraction[1]);
    const denominator = Number(fraction[2]);
    if (denominator === 0) return null;
    return round(numerator / denominator);
  }

  if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
    const value = Number(cleaned);
    return Number.isFinite(value) ? round(value) : null;
  }

  return null;
}

function round(value: number): number {
  // Three decimals is plenty for kitchen quantities and keeps stored values stable.
  return Math.round(value * 1000) / 1000;
}

/** Formats a stored quantity for display, preferring the original wording. */
export function formatQuantity(
  quantity: string | number | null | undefined,
  originalQuantityText: string | null | undefined,
): string {
  if (originalQuantityText) return originalQuantityText;
  if (quantity === null || quantity === undefined || quantity === "") return "";
  const value = typeof quantity === "string" ? Number(quantity) : quantity;
  if (!Number.isFinite(value)) return String(quantity);
  return Number.isInteger(value) ? String(value) : String(round(value));
}

/** Joins "2" + "כוס" into "2 כוס" / "כוס" without inventing a quantity. */
export function formatIngredientAmount(
  quantity: string | number | null | undefined,
  originalQuantityText: string | null | undefined,
  unit: string | null | undefined,
): string {
  return [formatQuantity(quantity, originalQuantityText), unit ?? ""]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}
