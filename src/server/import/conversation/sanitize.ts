/**
 * Text helpers for ChatGPT conversations.
 *
 * ChatGPT message parts contain Markdown plus JSX-like component tags
 * (`<AsyncImageGroup .../>`, `<row>`, `<badge>`). Those are rendering hints, not recipe text;
 * they must never reach the ingredient/step parser.
 */

const COMPONENT_BLOCK_NAMES = [
  "AsyncImage",
  "AsyncImageGroup",
  "row",
  "badge",
  "canvas",
  "details",
  "summary",
  "figure",
  "iframe",
  "video",
  "audio",
  "table",
];

/** Remove known ChatGPT component elements, including their inner text. */
function removeComponentBlocks(input: string): string {
  let result = input;

  for (const name of COMPONENT_BLOCK_NAMES) {
    // Self-closing form: <AsyncImage ... /> (attributes may contain braces, quotes, newlines).
    const selfClosing = new RegExp(`<${name}\\b[\\s\\S]*?\\/>`, "gi");
    result = result.replace(selfClosing, " ");
    // Paired form: <row ...>...</row>. Non-greedy; nested same-name components are not expected.
    const paired = new RegExp(`<${name}\\b[\\s\\S]*?<\\/${name}>`, "gi");
    result = result.replace(paired, " ");
  }

  // Remaining unpaired component-like tags (e.g. a truncated tag).
  result = result.replace(/<\/?[A-Z][A-Za-z0-9]*\b[^>]*>/g, " ");
  return result;
}

export function sanitizeChatGptText(input: string): string {
  return removeComponentBlocks(input)
    .replace(/\r/g, "")
    .replace(/\u00a0/g, " ")
    .replace(/[\u200b-\u200f\u202a-\u202e]/g, "")
    .split("\n")
    .map((line) => line.replace(/\s+See (?:less|more)$/i, "").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type MarkdownHeading = { level: number; text: string };

/** Parses an ATX Markdown heading (`## Title`). */
export function parseMarkdownHeading(line: string): MarkdownHeading | null {
  const match = line.trim().match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
  if (!match) return null;
  const level = match[1]?.length ?? 0;
  const text = stripInlineMarkdown(match[2] ?? "");
  return text === "" ? null : { level, text };
}

/** Removes Markdown emphasis/link syntax from a single line, preserving the words. */
export function stripInlineMarkdown(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** True for a standalone bold label such as `**מצרכים:**` or `**Instructions**`. */
export function boldLabelText(line: string): string | null {
  const trimmed = line.trim();
  const match = trimmed.match(/^\*\*(.+?)\*\*\s*:?$/);
  return match ? stripInlineMarkdown(match[1] ?? "") : null;
}

/** A line that is only a Markdown table separator (`|---|---|`). */
export function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

/** Convert a Markdown table row into a plain line so existing ingredient parsing can read it. */
export function tableRowToText(line: string): string {
  const cells = line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => stripInlineMarkdown(cell))
    .filter((cell) => cell !== "");
  return cells.join(" ");
}

export function firstNonEmptyLine(text: string): string {
  return text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
}
