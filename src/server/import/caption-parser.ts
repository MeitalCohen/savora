import type { RecipeFormValues } from "@/server/recipes/schema";

import { looksLikeIngredientLine, parseIngredientLine } from "./ingredient-line";

/**
 * Deterministic recipe extraction from a social caption.
 *
 * Captions in the wild are semi-structured: a title line, one or more "מצרכים / Ingredients"
 * blocks, and "אופן הכנה / Method" blocks, often separated by `|` instead of newlines. This
 * parser follows those headings and keeps every line verbatim — it never invents an
 * ingredient, amount, or step. When the structure is missing it returns `null` and the caller
 * falls back to a raw-caption draft (review required) rather than guessing.
 *
 * Hebrew is the primary target (the app is Hebrew-first) with English support alongside.
 */

export type CaptionParse = {
  title: string;
  description: string;
  language: string;
  ingredients: RecipeFormValues["ingredients"];
  steps: RecipeFormValues["steps"];
  sections: string[];
  warnings: string[];
};

const INGREDIENTS_HEADING =
  /^(?:מצרכים|רכיבים|חומרים|מצרכי)|^(?:ingredients?|you will need|what you need)\b/i;
const INSTRUCTIONS_HEADING =
  /^(?:אופן\s+ה?הכנה|אופן\s+ה?בישול|אופן\s+האפייה|הוראות|דרך\s+ה?הכנה|שלבי\s+ה?הכנה|הכנה\s*:)|^(?:instructions?|method|directions|steps)\b|^preparation(?!\s*time)\b/i;

const HASHTAG_ONLY = /^#\S+(?:\s+#\S+)*$/;
const SECTION_LABEL = /^[^:]{2,40}:$/;

type Block = { text: string; section: string | null };

export function parseRecipeCaption(caption: string): CaptionParse | null {
  const lines = normalizeLines(caption);
  if (lines.length === 0) return null;

  const preamble: string[] = [];
  const sections: string[] = [];
  const blocks: Block[] = [];
  const ingredientRows: Array<{ line: string; section: string | null }> = [];

  let mode: "preamble" | "ingredients" | "instructions" = "preamble";
  let section: string | null = null;
  let buffer: string[] = [];
  let bufferSection: string | null = null;

  const flush = (): void => {
    if (buffer.length === 0) return;
    const text = buffer.join(" ").replace(/\s+/g, " ").trim();
    if (text !== "") blocks.push({ text, section: bufferSection });
    buffer = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (isHeading(INGREDIENTS_HEADING, line)) {
      flush();
      mode = "ingredients";
      const qualifier = ingredientQualifier(line);
      if (qualifier) {
        section = qualifier;
        if (!sections.includes(qualifier)) sections.push(qualifier);
      }
      // "מצרכים: 2 כוסות קמח" — the heading and the first ingredient share a line.
      const inline = inlineHeadingContent(line);
      if (inline !== "") ingredientRows.push({ line: inline, section });
      continue;
    }

    if (isHeading(INSTRUCTIONS_HEADING, line)) {
      flush();
      mode = "instructions";
      bufferSection = section;
      const inline = inlineHeadingContent(line);
      if (inline !== "") buffer.push(inline);
      continue;
    }

    const label = sectionLabel(line);
    if (label !== null) {
      // A short "למילוי בשר:" style line starts a new block. Ingredients or instructions?
      // Decide from the following content line instead of guessing from the label.
      flush();
      const next = nextContentLine(lines, index);
      if (next !== null && looksLikeIngredientLine(next)) {
        mode = "ingredients";
        section = label;
        if (!sections.includes(label)) sections.push(label);
      } else {
        mode = "instructions";
        bufferSection = label;
        section = label;
      }
      continue;
    }

    if (mode === "preamble") {
      preamble.push(line);
      continue;
    }

    if (mode === "ingredients") {
      if (looksLikeIngredientLine(line)) {
        ingredientRows.push({ line, section });
        continue;
      }
      // Prose sneaked into the ingredient block: treat it as the start of the method.
      mode = "instructions";
      bufferSection = section;
      buffer.push(line);
      continue;
    }

    buffer.push(line);
  }

  flush();

  const steps = toSteps(blocks);
  if (ingredientRows.length === 0 && steps.length === 0) return null;

  const title = preamble[0]?.trim() ?? "";
  const description = preamble.slice(1).join("\n").trim().slice(0, 2000);
  const multiSection = sections.length > 1;

  const ingredients = ingredientRows.map(({ line, section: rowSection }) => {
    const named = splitNamedAmount(line);
    const parsed = parseIngredientLine(named?.amount ?? line);
    const name = named?.name ?? parsed.name;
    // Only a "Name: amount" line can contribute a leftover qualifier ("1 medium" -> "medium").
    const amountName =
      named === null || parsed.name === named.amount ? null : parsed.name;
    const notes = [
      amountName !== "" ? amountName : null,
      parsed.notes,
      multiSection && rowSection ? rowSection : null,
    ]
      .filter((value): value is string => Boolean(value))
      .join(" · ");

    return {
      name,
      quantity: parsed.quantity ?? "",
      unit: parsed.unit ?? "",
      notes,
      isOptional: /אופציונלי|optional|רשות/i.test(line),
      confidence: parsed.confidence,
    };
  });

  const warnings: string[] = [];
  if (ingredients.length === 0) warnings.push("no_ingredients");
  if (steps.length === 0) warnings.push("no_instructions");
  if (steps.length === 1 && (steps[0]?.text.length ?? 0) > 300) warnings.push("single_long_step");

  return {
    title,
    description,
    language: detectLanguage(`${title} ${description} ${ingredients.map((i) => i.name).join(" ")}`),
    ingredients,
    steps,
    sections,
    warnings,
  };
}

function normalizeLines(caption: string): string[] {
  const prepared = caption
    .replace(/\r/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e]/g, "")
    // Some captions separate every field with "|" instead of newlines.
    .replace(/\s*\|\s*/g, "\n");

  return prepared
    .split("\n")
    .map((line) => line.replace(/^[-–—•*·]\s+/, "").trim())
    .filter((line) => line !== "")
    .filter((line) => !HASHTAG_ONLY.test(line));
}

function isHeading(pattern: RegExp, line: string): boolean {
  if (line.length > 80) return false;
  return pattern.test(line);
}

/** "מצרכים ללחמניות:" -> "ללחמניות" ; "מצרכים: 2 כוסות" -> null ; "Ingredients:" -> null */
function ingredientQualifier(line: string): string | null {
  const rest = line
    .replace(/^(?:מצרכים|רכיבים|חומרים|מצרכי)/, "")
    .replace(/^(?:ingredients?|you will need|what you need)/i, "")
    .split(":")[0]
    .trim();

  return rest === "" ? null : rest.slice(0, 40);
}

/** Text after the first colon on a heading line ("אופן הכנה: לערבב" -> "לערבב"). */
function inlineHeadingContent(line: string): string {
  const index = line.indexOf(":");
  return index === -1 ? "" : line.slice(index + 1).trim();
}

function sectionLabel(line: string): string | null {
  if (!SECTION_LABEL.test(line)) return null;
  const label = line.replace(/:$/, "").trim();
  if (label === "" || isHeading(INGREDIENTS_HEADING, label) || isHeading(INSTRUCTIONS_HEADING, label)) {
    return null;
  }
  return label;
}

function nextContentLine(lines: string[], index: number): string | null {
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const candidate = lines[cursor];
    if (candidate === undefined) return null;
    if (isHeading(INGREDIENTS_HEADING, candidate) || isHeading(INSTRUCTIONS_HEADING, candidate)) {
      return null;
    }
    return candidate;
  }
  return null;
}

function toSteps(blocks: Block[]): RecipeFormValues["steps"] {
  const steps: RecipeFormValues["steps"] = [];

  for (const block of blocks) {
    for (const text of splitStepText(block.text)) {
      if (steps.length >= 100) return steps;
      steps.push({
        text,
        durationMinutes: "",
        temperatureValue: "",
        temperatureUnit: "",
        notes: block.section ?? "",
      });
    }
  }

  return steps;
}

/** Numbered lists and sentences become separate steps; a run-on paragraph stays one step. */
function splitStepText(text: string): string[] {
  const trimmed = text.trim();
  if (trimmed === "") return [];

  if (/(?:^|\s)\d+[.)]\s/.test(trimmed)) {
    const parts = trimmed
      .split(/\s*(?=(?:^|\s)\d+[.)]\s)/)
      .map((part) => part.trim().replace(/^\d+[.)]\s*/, ""))
      .filter((part) => part !== "");
    if (parts.length > 1) return parts;
  }

  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part !== "");

  return sentences.length > 1 ? sentences : [trimmed];
}

/** "Zucchini: 1 medium" -> { name: "Zucchini", amount: "1 medium" } */
function splitNamedAmount(line: string): { name: string; amount: string } | null {
  const match = line.match(/^([^:]{1,80}):\s*(.+)$/);
  if (!match) return null;

  const name = match[1].trim();
  const amount = match[2].trim();
  if (name === "" || amount === "") return null;
  if (!looksLikeIngredientLine(amount)) return null;

  return { name, amount };
}

function detectLanguage(text: string): string {
  return /[\u0590-\u05ff]/.test(text) ? "he" : "en";
}
