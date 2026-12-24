import type { RecipeFormValues } from "@/server/recipes/schema";

import { looksLikeIngredientLine, parseIngredientLine } from "./ingredient-line";

/**
 * Deterministic recipe extraction from a social caption.
 *
 * Captions in the wild are semi-structured: a title line, one or more "מצרכים / Ingredients"
 * blocks, and "אופן הכנה / Method" blocks, often separated by `|` instead of newlines. This
 * parser follows those headings and keeps every line verbatim — it never invents an
 * ingredient, amount, or step.
 *
 * Parsing is staged:
 * 1. Explicit section headings, including combined ones such as "מצרכים ואופן הכנה" and
 *    "Ingredients and instructions".
 * 2. When headings are missing, a structural fallback separates ingredients from steps using
 *    numbering, quantity/unit patterns, and method-like prose.
 * 3. The structure must be present; otherwise the parser returns `null` and the caller falls back
 *    to a raw-caption draft (review required) rather than guessing.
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

export const INGREDIENTS_HEADING =
  /^(?:מצרכים|רכיבים|חומרים|מצרכי)|^(?:ingredients?|you will need|what you need)\b/i;
export const INSTRUCTIONS_HEADING =
  /^(?:אופן\s+ה?הכנה|אופן\s+ה?בישול|אופן\s+האפייה|הוראות|דרך\s+ה?הכנה|שלבי\s+ה?הכנה|הכנה\s*:)|^(?:instructions?|method|directions|steps)\b|^preparation(?!\s*time)\b/i;

/** "מצרכים ואופן הכנה", "מצרכים והכנה", "Ingredients and instructions", "Ingredients & method". */
export const COMBINED_HEADING =
  /^(?:מצרכים|רכיבים|חומרים)\s+ו(?:אופן\s+)?ה?(?:כנה|בישול|אפייה)|^(?:מצרכים|רכיבים|חומרים)\s+ו(?:הוראות|שלבי)|^ingredients?\s*(?:&|and|\+|\/)\s*(?:instructions?|method|directions?|steps?|preparation)\b/i;

const HASHTAG_ONLY = /^#\S+(?:\s+#\S+)*$/;
const SECTION_LABEL = /^[^:]{2,40}:$/;

/** Lines that are UI/social boilerplate rather than recipe content. */
const SOCIAL_BOILERPLATE = [
  /^see (?:less|more)$/i,
  /לשמור את הסרטון/,
  /לשלוח למי/,
  /לעקוב אחרי העמוד/,
  /^(?:follow|like|share|subscribe|comment|save this (?:post|video|reel)|tag a friend)\b/i,
];

/** A line that starts like a method sentence even without a terminal period. */
const INSTRUCTION_START =
  /^(?:לערבב|לאפות|לבשל|לטגן|להכניס|להוסיף|להשרות|לשמור|לשלוח|לעקוב|מערבבים|אופים|מטגנים|מבשלים|נוסיף|נעביר|נטחן|mix|bake|cook|fry|add|serve|heat|combine|stir|pour|place|preheat)/i;

type Block = { text: string; section: string | null };

type IngredientRow = { line: string; section: string | null };

type ParsedBlocks = {
  preamble: string[];
  sections: string[];
  blocks: Block[];
  ingredientRows: IngredientRow[];
};

type Mode = "preamble" | "ingredients" | "instructions";

export function parseRecipeCaption(caption: string): CaptionParse | null {
  const lines = normalizeLines(caption);
  if (lines.length === 0) return null;

  // 1. Explicit headings (including combined ingredient+method headings).
  const headed = parseWithHeadings(lines);
  const headedHasIngredients = headed.ingredientRows.length > 0;
  const headedSteps = toSteps(headed.blocks).length;

  if (headedHasIngredients && headedSteps > 0) return buildParse(headed);

  // 2. Structural fallback for captions without usable headings, or a heading that only found
  //    one half of the recipe.
  const unheaded = parseWithoutHeadings(lines);
  if (unheaded && unheaded.ingredientRows.length > 0) {
    const unheadedSteps = toSteps(unheaded.blocks).length;
    if (!headedHasIngredients || unheadedSteps > 0) {
      return buildParse(unheaded);
    }
  }

  if (headedHasIngredients || headedSteps > 0) return buildParse(headed);
  return null;
}

function parseWithHeadings(lines: string[]): ParsedBlocks {
  const preamble: string[] = [];
  const sections: string[] = [];
  const blocks: Block[] = [];
  const ingredientRows: IngredientRow[] = [];

  let mode: Mode = "preamble";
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
    if (line === undefined) continue;

    if (isHeading(COMBINED_HEADING, line)) {
      flush();
      mode = "ingredients";
      const inline = inlineHeadingContent(line);
      if (inline !== "") {
        if (looksLikeIngredientLine(inline) || looksLikeIngredientPhrase(inline)) {
          ingredientRows.push({ line: inline, section });
        } else {
          mode = "instructions";
          bufferSection = section;
          buffer.push(inline);
        }
      }
      continue;
    }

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
      // Some real ingredients have no leading quantity or known unit ("מיץ מחצי לימון סחוט").
      // Keep short non-sentence lines in the ingredient block instead of switching to method.
      if (looksLikeIngredientPhrase(line)) {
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

  return { preamble, sections, blocks, ingredientRows };
}

/**
 * Fallback when no ingredient heading is present: split by numbering, quantity/unit lines, and
 * method-like prose. The first line is normally the title; lines before the first recipe line
 * become the description. Returns `null` when it cannot recognize both an ingredient and a step
 * region, so unstructured promotional captions still go to the raw-caption draft.
 */
function parseWithoutHeadings(lines: string[]): ParsedBlocks | null {
  if (lines.length === 0) return null;

  const preamble: string[] = [];
  const sections: string[] = [];
  const blocks: Block[] = [];
  const ingredientRows: IngredientRow[] = [];

  let mode: Mode = "preamble";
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
    if (line === undefined) continue;

    if (isHeading(COMBINED_HEADING, line) || isHeading(INGREDIENTS_HEADING, line)) {
      flush();
      mode = "ingredients";
      const inline = inlineHeadingContent(line);
      if (inline !== "") {
        if (looksLikeIngredientLine(inline) || looksLikeIngredientPhrase(inline)) {
          ingredientRows.push({ line: inline, section });
        } else {
          mode = "instructions";
          bufferSection = section;
          buffer.push(inline);
        }
      }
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

    const marker = splitListMarker(line);
    const content = marker.text;
    const strong = looksLikeIngredientLine(content);
    const phrase = looksLikeIngredientPhrase(content);
    const instruction = looksLikeInstructionLine(content);

    // Keep the very first title line as preamble unless it is clearly recipe content already.
    if (index === 0 && mode === "preamble" && !marker.numbered && !strong) {
      preamble.push(line);
      continue;
    }

    if (mode === "preamble") {
      if (marker.numbered && !strong && !phrase) {
        mode = "instructions";
        bufferSection = null;
        buffer.push(content);
        continue;
      }
      if (strong || (marker.numbered && phrase)) {
        mode = "ingredients";
        ingredientRows.push({ line: content, section });
        continue;
      }
      if (instruction) {
        mode = "instructions";
        bufferSection = null;
        buffer.push(content);
        continue;
      }
      preamble.push(line);
      continue;
    }

    if (mode === "ingredients") {
      if (strong) {
        ingredientRows.push({ line: content, section });
        continue;
      }
      if (marker.numbered && (instruction || !phrase)) {
        flush();
        mode = "instructions";
        bufferSection = section;
        buffer.push(content);
        continue;
      }
      if (phrase) {
        ingredientRows.push({ line: content, section });
        continue;
      }
      flush();
      mode = "instructions";
      bufferSection = section;
      buffer.push(content);
      continue;
    }

    // Instructions mode: a numbered line starts a new step; other lines continue the current one.
    if (marker.numbered) {
      flush();
      buffer.push(content);
      continue;
    }
    buffer.push(content);
  }

  flush();

  return { preamble, sections, blocks, ingredientRows };
}

function buildParse(parsed: ParsedBlocks): CaptionParse {
  const steps = toSteps(parsed.blocks);
  const title = parsed.preamble[0]?.trim() ?? "";
  const description = parsed.preamble.slice(1).join("\n").trim().slice(0, 2000);
  const multiSection = parsed.sections.length > 1;

  const ingredients = parsed.ingredientRows.map(({ line, section: rowSection }) => {
    const named = splitNamedAmount(line);
    const parsedLine = parseIngredientLine(named?.amount ?? line);
    const name = named?.name ?? parsedLine.name;
    // Only a "Name: amount" line can contribute a leftover qualifier ("1 medium" -> "medium").
    const amountName =
      named === null || parsedLine.name === named.amount ? null : parsedLine.name;
    const notes = [
      amountName !== "" ? amountName : null,
      parsedLine.notes,
      multiSection && rowSection ? rowSection : null,
    ]
      .filter((value): value is string => Boolean(value))
      .join(" · ");

    return {
      name,
      quantity: parsedLine.quantity ?? "",
      unit: parsedLine.unit ?? "",
      notes,
      isOptional: /אופציונלי|optional|רשות/i.test(line),
      confidence: parsedLine.confidence,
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
    sections: parsed.sections,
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
    .map((line) =>
      line
        .trim()
        .replace(/\s+See (?:less|more)$/i, "")
        // Markdown list/emphasis markers are style, not content.
        .replace(/^[*_~]+\s*/, "")
        .replace(/^[-–—•*·▢□☐✓✔▫▪◦‣❑◻◼●○]\s*/, "")
        .replace(/\s*[*_~]+$/, "")
        .trim(),
    )
    .filter((line) => line !== "")
    .filter((line) => !HASHTAG_ONLY.test(line))
    .filter((line) => !SOCIAL_BOILERPLATE.some((pattern) => pattern.test(line)));
}

function splitListMarker(line: string): { text: string; numbered: boolean } {
  const match = line.match(
    /^(?:\(?(\d{1,2})[.)]|(\d{1,2})\s*[-–—:])\s+(.+)$/,
  );
  if (!match) return { text: line, numbered: false };
  return { text: (match[3] ?? line).trim(), numbered: true };
}

function looksLikeIngredientPhrase(line: string): boolean {
  const value = line.trim();
  if (value.length === 0 || value.length > 80) return false;
  if (/[.!?]$/.test(value)) return false;
  if (INSTRUCTION_START.test(value)) return false;
  return true;
}

function looksLikeInstructionLine(line: string): boolean {
  const value = line.trim();
  if (value === "") return false;
  if (INSTRUCTION_START.test(value)) return true;
  return /[.!?]$/.test(value);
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
  if (
    label === "" ||
    isHeading(COMBINED_HEADING, label) ||
    isHeading(INGREDIENTS_HEADING, label) ||
    isHeading(INSTRUCTIONS_HEADING, label)
  ) {
    return null;
  }
  return label;
}

function nextContentLine(lines: string[], index: number): string | null {
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const candidate = lines[cursor];
    if (candidate === undefined) return null;
    if (
      isHeading(COMBINED_HEADING, candidate) ||
      isHeading(INGREDIENTS_HEADING, candidate) ||
      isHeading(INSTRUCTIONS_HEADING, candidate)
    ) {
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
