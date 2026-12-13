/**
 * Deterministic ingredient-line parsing for imported recipes.
 *
 * "2 cups flour" / "1/2 כוס סוכר" / "חופן מלח" -> quantity, unit, name.
 * The rule from the brief still applies: never invent. When a line does not start with a
 * quantity, the quantity stays null and the whole line becomes the ingredient name — the
 * original wording is never dropped.
 */

export type ParsedIngredientLine = {
  name: string;
  /** Raw quantity text ("2", "1/2", "2-3"); parsed into a number later by the domain. */
  quantity: string | null;
  unit: string | null;
  notes: string | null;
  confidence: "HIGH" | "MEDIUM" | "LOW";
};

/** Units recognized so the *name* does not swallow the unit. Matched case-insensitively. */
const UNIT_LEXICON = new Set(
  [
    // Hebrew
    "קילוגרם",
    "קילו",
    'ק"ג',
    "קג",
    "גרם",
    "גר'",
    "גר",
    "מיליליטר",
    'מ"ל',
    "מל",
    "ליטר",
    "ליטרים",
    "כוס",
    "כוסות",
    "כוסית",
    "כף",
    "כפות",
    "כפית",
    "כפיות",
    "יחידה",
    "יחידות",
    "חבילה",
    "חבילות",
    "קופסה",
    "קופסאות",
    "סלסילה",
    "סלסילות",
    "שן",
    "שיניים",
    "שיני",
    "גבעול",
    "גבעולים",
    "ראש",
    "ראשים",
    "צרור",
    "צרורות",
    "קורט",
    "כוסיות",
    "עלה",
    "עלים",
    "פרוסה",
    "פרוסות",
    "פרי",
    "פירות",
    "חופן",
    "קמצוץ",
    "טיפה",
    "טיפות",
    "מנה",
    "מנות",
    // English
    "cup",
    "cups",
    "tablespoon",
    "tablespoons",
    "tbsp",
    "tbs",
    "teaspoon",
    "teaspoons",
    "tsp",
    "gram",
    "grams",
    "gr",
    "g",
    "kg",
    "kilogram",
    "kilograms",
    "ml",
    "milliliter",
    "milliliters",
    "l",
    "liter",
    "liters",
    "litre",
    "litres",
    "ounce",
    "ounces",
    "oz",
    "pound",
    "pounds",
    "lb",
    "lbs",
    "clove",
    "cloves",
    "can",
    "cans",
    "pinch",
    "pinches",
    "bunch",
    "bunches",
    "slice",
    "slices",
    "piece",
    "pieces",
    "stick",
    "sticks",
    "package",
    "packages",
    "pkg",
    "sprig",
    "sprigs",
  ].map((unit) => unit.toLowerCase()),
);

const QUANTITY_PATTERNS: RegExp[] = [
  // "1 1/2" (mixed fraction)
  /^(\d+)\s+(\d+)\s*\/\s*(\d+)/,
  // "1/2"
  /^(\d+)\s*\/\s*(\d+)/,
  // "2-3" or "2–3" (a range is kept as text, never averaged)
  /^(\d+(?:[.,]\d+)?\s*[-–—]\s*\d+(?:[.,]\d+)?)/,
  // "½"
  /^([½¼¾⅓⅔⅛⅜⅝⅞])/,
  // "3 וחצי" / "2 ורבע" (Hebrew "and a half/quarter")
  /^(\d+\s+(?:ו?חצי|ו?רבע|ו?שליש))/,
  // "חצי" / "רבע" / "שליש" as a standalone word (lookahead keeps "חציל" out)
  /^(ו?חצי|ו?רבע|ו?שליש)(?=\s|$)/,
  // "2" / "1.5" / "1,5"
  /^(\d+(?:[.,]\d+)?)/,
];

const PARENTHETICAL = /\(([^)]+)\)/g;

export function parseIngredientLine(input: string): ParsedIngredientLine {
  const original = clean(input);
  if (original === "") {
    return { name: "", quantity: null, unit: null, notes: null, confidence: "LOW" };
  }

  const notes: string[] = [];
  const withoutNotes = original.replace(PARENTHETICAL, (_match, inner: string) => {
    const note = clean(inner);
    if (note !== "") notes.push(note);
    return " ";
  });

  const line = clean(withoutNotes);

  let quantity: string | null = null;
  let rest = line;
  let unitLeads: string | null = null;

  // Hebrew/Arabic-style idiom where the unit comes first: "כוס וחצי מים", "כף ורבע סוכר".
  const unitFirst = line.match(/^([^\s:]+)\s+(ו?חצי|ו?רבע)(?=\s|$)/);
  if (unitFirst && isUnitToken(unitFirst[1])) {
    unitLeads = unitFirst[1];
    quantity = unitFirst[2].includes("חצי") ? "1.5" : "1.25";
    rest = clean(line.slice(unitFirst[0].length));
  }

  for (const pattern of unitLeads ? [] : QUANTITY_PATTERNS) {
    const match = line.match(pattern);
    if (!match) continue;
    // The whole match is the quantity text: group 1 alone would truncate "1/2" to "1".
    quantity = clean(match[0]);
    rest = clean(line.slice(match[0].length));
    break;
  }

  // Drop connector words between quantity and unit ("של", "of").
  rest = rest.replace(/^(?:של|of)\s+/i, "");

  let unit: string | null = null;
  let name = rest;

  const firstToken = rest.split(/\s+/)[0] ?? "";
  const normalizedToken = normalizeUnitToken(firstToken);

  if (unitLeads !== null) {
    unit = cleanUnit(unitLeads);
  } else if (normalizedToken !== "" && UNIT_LEXICON.has(normalizedToken)) {
    unit = cleanUnit(firstToken);
    name = clean(rest.slice(firstToken.length));
  }

  name = cleanName(name);
  if (name === "") name = original;

  const notesText = notes.length > 0 ? notes.join("; ") : null;

  return {
    name,
    quantity,
    unit,
    notes: notesText,
    confidence: quantity !== null && unit !== null ? "HIGH" : quantity !== null ? "MEDIUM" : "LOW",
  };
}

export function normalizeUnitToken(token: string): string {
  return token
    .replace(/[״”“]/g, '"')
    .replace(/[׳‘’]/g, "'")
    .toLowerCase()
    .replace(/[.,;:]+$/, "")
    .replace(/^["']+|["']+$/g, (quotes) => quotes)
    .trim();
}

export function isUnitToken(token: string): boolean {
  return UNIT_LEXICON.has(normalizeUnitToken(token));
}

/**
 * True when a line plausibly starts a recipe ingredient ("2 cups…", "כוס וחצי…", "חופן…").
 * Used by the caption parser to tell ingredient lists from prose.
 */
export function looksLikeIngredientLine(line: string): boolean {
  const value = line.trim();
  if (value === "") return false;
  if (QUANTITY_PATTERNS.some((pattern) => pattern.test(value))) return true;

  const firstToken = value.split(/\s+/)[0] ?? "";
  if (isUnitToken(firstToken)) return true;

  // "Zucchini: 1 medium", "Smoked salmon: 100 g" — name first, amount after the colon.
  const colon = value.match(/^([^:]{1,80}):\s*(.+)$/);
  if (colon) {
    const amount = colon[2].trim();
    if (QUANTITY_PATTERNS.some((pattern) => pattern.test(amount))) return true;
    return isUnitToken(amount.split(/\s+/)[0] ?? "");
  }

  return false;
}

function cleanUnit(value: string): string {
  return value.replace(/[.,;:]+$/, "");
}

function cleanName(value: string): string {
  return clean(value.replace(/^[-–—:,\s]+/, "").replace(/[,;]+$/, ""));
}

function clean(value: string): string {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}
