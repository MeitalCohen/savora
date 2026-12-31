import type { RecipeFormValues } from "@/server/recipes/schema";

import {
  COMBINED_HEADING,
  INGREDIENTS_HEADING,
  INSTRUCTIONS_HEADING,
  parseRecipeCaption,
} from "../caption-parser";
import {
  boldLabelText,
  isTableSeparator,
  parseMarkdownHeading,
  stripInlineMarkdown,
  tableRowToText,
  type MarkdownHeading,
} from "./sanitize";

export type RecipeOccurrence = {
  title: string;
  values: RecipeFormValues;
  warnings: string[];
  sourceTurnIndex: number;
  extras: string[];
};

export type TurnSegmentation = {
  recipes: RecipeOccurrence[];
  extras: string[];
};

type LineInfo = {
  raw: string;
  heading: MarkdownHeading | null;
  plain: string;
  bold: string | null;
};

const EXTRA_LABEL =
  /^(?:עוד(?:\s|:|$)|אפשרויות|אפשרות|המלצה|המלצות|ההמלצה|הבחירה|טיפ|הגשה|להגשה|התאמ|שילוב|וריאציות|אלטרנטיב|הערות|options?|alternatives?|variations?|serving|servings?|tips?|recommendation|notes?|if you want|let me know)/i;

function isSectionHeading(text: string): boolean {
  return (
    COMBINED_HEADING.test(text) || INGREDIENTS_HEADING.test(text) || INSTRUCTIONS_HEADING.test(text)
  );
}

function isIngredientHeading(text: string): boolean {
  return INGREDIENTS_HEADING.test(text) || COMBINED_HEADING.test(text);
}

function isInstructionHeading(text: string): boolean {
  return INSTRUCTIONS_HEADING.test(text) || COMBINED_HEADING.test(text);
}

function lineText(info: LineInfo): string {
  return info.heading ? info.heading.text : stripInlineMarkdown(info.raw);
}

function isExtrasLabel(info: LineInfo): boolean {
  const text = lineText(info);
  if (text === "") return false;
  const looksLikeLabel =
    info.heading !== null ||
    info.bold !== null ||
    /:\s*$/.test(stripInlineMarkdown(info.raw));
  return looksLikeLabel && EXTRA_LABEL.test(text);
}

function transformBlockLines(lines: LineInfo[], skipIndexes: Set<number>): string[] {
  const output: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (skipIndexes.has(index)) continue;
    const info = lines[index];
    if (!info) continue;
    const raw = info.raw.trim();
    if (raw === "") {
      output.push("");
      continue;
    }
    if (isTableSeparator(raw)) continue;
    if (raw.startsWith("|")) {
      output.push(tableRowToText(raw));
      continue;
    }
    if (info.heading) {
      if (isSectionHeading(info.heading.text)) {
        output.push(info.heading.text);
      } else {
        // Component/subsection heading: a trailing colon makes the existing parser treat it as
        // a section label instead of prose or an ingredient.
        output.push(`${info.heading.text}:`);
      }
      continue;
    }
    output.push(raw);
  }
  return output;
}

/** Remove prose after the instructions that is clearly an extra (tips, serving, alternatives). */
function findRecipeEnd(lines: LineInfo[], instructionIndex: number): number {
  let end = lines.length;
  for (let index = instructionIndex + 1; index < lines.length; index += 1) {
    const info = lines[index];
    if (!info) continue;
    if (isExtrasLabel(info)) {
      end = index;
      break;
    }
    if (info.heading && info.heading.level <= 2 && !isSectionHeading(info.heading.text)) {
      end = index;
      break;
    }
    if (info.plain === "---") {
      end = index;
      break;
    }
  }
  return end;
}

function buildOccurrence(
  lines: LineInfo[],
  regionStart: number,
  regionEnd: number,
  titleInfo: { text: string; index: number } | null,
  sourceTurnIndex: number,
): RecipeOccurrence | null {
  // Find the first ingredient and instruction headings in the region.
  let ingredientIndex = -1;
  let instructionIndex = -1;
  for (let index = regionStart; index < regionEnd; index += 1) {
    const info = lines[index];
    if (!info) continue;
    const text = lineText(info);
    if (ingredientIndex === -1 && isIngredientHeading(text)) ingredientIndex = index;
    if (ingredientIndex !== -1 && index >= ingredientIndex && instructionIndex === -1 && isInstructionHeading(text)) {
      instructionIndex = index;
    }
  }
  if (ingredientIndex === -1 || instructionIndex === -1) return null;

  const end = findRecipeEnd(lines.slice(0, regionEnd), instructionIndex);
  const extrasText = lines
    .slice(end, regionEnd)
    .map((info) => stripInlineMarkdown(info.raw))
    .filter((text) => text !== "");

  const skip = new Set<number>();
  if (titleInfo && titleInfo.index >= regionStart && titleInfo.index < end) {
    skip.add(titleInfo.index - regionStart);
  }

  const block = transformBlockLines(lines.slice(regionStart, end), skip);
  const parsed = parseRecipeCaption(block.join("\n"));
  if (!parsed) return null;
  if (parsed.ingredients.length === 0 && parsed.steps.length === 0) return null;

  const fallbackTitle = parsed.title.trim();
  const title = (titleInfo?.text ?? fallbackTitle).trim().slice(0, 200) || "מתכון מייבוא";

  const values: RecipeFormValues = {
    title,
    description: parsed.description,
    status: "NEEDS_REVIEW",
    language: parsed.language,
    prepTime: "",
    cookTime: "",
    totalTime: "",
    servings: "",
    difficulty: "",
    notes: "",
    sourceUrl: "",
    imageData: "",
    removeImage: false,
    categoryId: "",
    newCategoryName: "",
    ingredients: parsed.ingredients,
    steps: parsed.steps,
  };

  return {
    title,
    values,
    warnings: parsed.warnings,
    sourceTurnIndex,
    extras: extrasText,
  };
}

/**
 * Split one message into recipe blocks. Top-level Markdown headings (H1/H2) are recipe regions;
 * a region becomes a candidate only when it contains both an ingredients heading and an
 * instructions heading. Trailing tips/alternatives are cut out of the recipe and kept as extras.
 */
export function segmentTurn(text: string, sourceTurnIndex: number): TurnSegmentation {
  const rawLines = text.split("\n");
  const lines: LineInfo[] = rawLines.map((raw) => {
    const heading = parseMarkdownHeading(raw);
    const bold = boldLabelText(raw);
    return {
      raw,
      heading,
      plain: stripInlineMarkdown(raw),
      bold: bold ? stripInlineMarkdown(bold) : null,
    };
  });

  const regions: Array<{ start: number; end: number; heading: MarkdownHeading | null }> = [];
  const topHeadings: number[] = [];
  lines.forEach((info, index) => {
    if (info.heading && info.heading.level <= 2) topHeadings.push(index);
  });

  if (topHeadings.length === 0) {
    regions.push({ start: 0, end: lines.length, heading: null });
  } else {
    if (topHeadings[0] !== 0) {
      regions.push({ start: 0, end: topHeadings[0] ?? lines.length, heading: null });
    }
    topHeadings.forEach((start, i) => {
      const end = topHeadings[i + 1] ?? lines.length;
      const heading = lines[start]?.heading ?? null;
      regions.push({ start, end, heading });
    });
  }

  const recipes: RecipeOccurrence[] = [];
  const extras: string[] = [];

  for (const region of regions) {
    // A region heading is the AI's suggested recipe name unless it is itself a section heading.
    let titleInfo: { text: string; index: number } | null = null;
    if (region.heading && !isSectionHeading(region.heading.text)) {
      titleInfo = { text: region.heading.text, index: region.start };
    }

    const firstIngredient = (() => {
      for (let index = region.start; index < region.end; index += 1) {
        const info = lines[index];
        if (info && isIngredientHeading(lineText(info))) return index;
      }
      return -1;
    })();

    if (firstIngredient !== -1 && !titleInfo) {
      // Fallback title: a standalone bold line before the ingredients, not a section label.
      for (let index = region.start; index < firstIngredient; index += 1) {
        const info = lines[index];
        if (!info) continue;
        const bold = info.bold;
        if (bold && !isSectionHeading(bold) && !EXTRA_LABEL.test(bold)) {
          titleInfo = { text: bold, index };
        }
      }
    }

    const occurrence = buildOccurrence(lines, region.start, region.end, titleInfo, sourceTurnIndex);
    if (occurrence) {
      recipes.push(occurrence);
      extras.push(...occurrence.extras);
    } else {
      const text = region.heading ? region.heading.text : "";
      if (text && EXTRA_LABEL.test(text)) extras.push(text);
    }
  }

  return { recipes, extras };
}
