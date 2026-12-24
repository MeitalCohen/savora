/**
 * Deterministic folder tag colors.
 *
 * Every folder gets a stable color derived from its id, so a recipe's folder tag keeps the same
 * color on the library card and on the recipe page, and folders/subfolders can be told apart.
 * The palette uses the app's semantic colors plus four extra tokens defined in globals.css.
 */
const TONES = [
  "accent",
  "success",
  "warning",
  "danger",
  "blue",
  "teal",
  "purple",
  "pink",
] as const;

type Tone = (typeof TONES)[number];

export type CategoryColor = {
  /** CSS color values for text/border/background. */
  color: string;
  soft: string;
  border: string;
};

const BASE_TONES = new Set<Tone>(["accent", "success", "warning", "danger"]);

function cssVar(tone: Tone, suffix: "" | "-soft"): string {
  return BASE_TONES.has(tone)
    ? `var(--${tone}${suffix})`
    : `var(--cat-${tone}${suffix})`;
}

function hashId(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function categoryColor(categoryId: string): CategoryColor {
  const tone = TONES[hashId(categoryId) % TONES.length];
  const color = cssVar(tone, "");
  return {
    color,
    soft: cssVar(tone, "-soft"),
    border: `color-mix(in srgb, ${color} 35%, transparent)`,
  };
}
