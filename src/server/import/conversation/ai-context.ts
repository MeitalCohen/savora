import type { LocalExtractionResult } from "./extract-local";
import { sanitizeChatGptText, stripInlineMarkdown } from "./sanitize";
import type { ConversationTurn, ConversationTranscript } from "./transcript";

export type ConversationAIContext = {
  transcript: string;
  localCandidateTitles: string[];
  localCandidateSummaries: string;
  mode: "proposals" | "full";
};

const BOILERPLATE_LINE =
  /^(?:בתיאבון|בהצלחה|תהנו|let me know\b|if you want,?\s*i can\b|would you like\b|hope you enjoy\b|enjoy your meal\b)/i;

function clip(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(0, maxChars - 1))}…`;
}

/**
 * Reduce text sent to the AI. The local parser already knows headings/structure; the AI only
 * needs the words, so Markdown syntax, URLs, image syntax, emoji and empty lines are stripped.
 */
export function compactTextForAI(raw: string, maxChars = Number.POSITIVE_INFINITY): string {
  const cleaned = sanitizeChatGptText(raw);
  const lines: string[] = [];

  for (const rawLine of cleaned.split("\n")) {
    let line = rawLine.trim();
    if (line === "" || line === "---" || /^\|?[\s:|-]+\|?$/.test(line)) continue;

    line = line
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      // Never forward images/file attachments: HTML tags, data URIs, blob/file/sandbox links.
      .replace(/<[^>\n]+>/g, " ")
      .replace(/(?:data|blob|file|sandbox|attachment|file-service):[^\s)]+/gi, "")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/^#{1,6}\s*/, "")
      .replace(/^>\s*/, "")
      .replace(/^[-*+•▢□☐✓✔▫▪◦‣❑◻◼●○]\s+/, "")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");
    line = stripInlineMarkdown(line).replace(/\s+/g, " ").trim();

    if (line === "") continue;
    // A conversational closing offer means the rest of that turn is chat chrome, not recipe text.
    if (BOILERPLATE_LINE.test(line)) break;
    // Drop consecutive duplicate lines (common in copied chat text).
    if (lines[lines.length - 1] === line) continue;
    lines.push(line);
  }

  return clip(lines.join("\n"), maxChars);
}

function ingredientSummary(ingredient: {
  name: string;
  quantity: string;
  unit: string;
  notes: string;
}): string {
  const amount = [ingredient.quantity, ingredient.unit].filter((part) => part.trim() !== "").join(" ");
  return [
    amount,
    ingredient.name,
    ingredient.notes.trim() === "" ? "" : `(${ingredient.notes.trim()})`,
  ]
    .filter((part) => part !== "")
    .join(" ")
    .trim();
}

function candidateContext(
  candidate: LocalExtractionResult["candidates"][number],
  transcript: ConversationTranscript,
): string {
  const latest = candidate.versions[candidate.versions.length - 1];
  if (!latest) return "";
  const values = latest.values;
  const unresolved = candidate.proposals.filter((proposal) => proposal.patches.length === 0);

  const lines = [
    `Existing recipe candidate: ${candidate.title}`,
    `Current ingredients: ${values.ingredients.map(ingredientSummary).join("; ")}`,
    `Current steps: ${values.steps.map((step, index) => `${index + 1}. ${step.text}`).join(" ")}`,
  ];
  if (values.title.trim() !== candidate.title.trim()) {
    lines.splice(1, 0, `Current title: ${values.title}`);
  }

  if (values.description.trim() !== "") {
    lines.push(`Description: ${clip(compactTextForAI(values.description, 300), 300)}`);
  }

  for (const proposal of unresolved) {
    const turns = transcript.turns.filter((turn) =>
      proposal.sourceTurnIndices.includes(turn.index),
    );
    const userTurn = turns.find((turn) => turn.role === "user");
    const assistantTurn = turns.find((turn) => turn.role === "assistant");
    const userText = compactTextForAI(userTurn?.text ?? proposal.userRequestExcerpt, 300);
    const assistantText = compactTextForAI(
      assistantTurn?.text ?? proposal.assistantResponseExcerpt,
      800,
    );

    const proposalLines = [`Unresolved change: ${proposal.title}`];
    if (userText !== "" && userText !== proposal.title) proposalLines.push(`User asked: ${userText}`);
    if (assistantText !== "") proposalLines.push(`Assistant answered: ${assistantText}`);
    lines.push(proposalLines.join("\n"));
  }

  return lines.join("\n");
}

/**
 * Build the smallest useful AI input:
 * - If local extraction found recipes and only partial changes need AI patches, send ONLY those
 *   candidates and their specific change excerpts (no unrelated turns/recipes).
 * - Otherwise send a compacted transcript for the full extraction fallback.
 */
export function buildConversationAIContext(input: {
  transcript: ConversationTranscript;
  local: LocalExtractionResult;
  maxChars: number;
}): ConversationAIContext {
  const targets = input.local.candidates.filter((candidate) =>
    candidate.proposals.some((proposal) => proposal.patches.length === 0),
  );

  if (targets.length > 0) {
    const focused = targets
      .map((candidate) => candidateContext(candidate, input.transcript))
      .filter((part) => part !== "")
      .join("\n\n");
    return {
      transcript: clip(focused, input.maxChars),
      localCandidateTitles: targets.map((candidate) => candidate.title),
      localCandidateSummaries: targets.map((candidate) => `- ${candidate.title}`).join("\n"),
      mode: "proposals",
    };
  }

  const turns: ConversationTurn[] = input.transcript.turns;
  const parts: string[] = [];
  for (const turn of turns) {
    const text = compactTextForAI(turn.text, 4000);
    if (text === "") continue;
    parts.push(`[${turn.index}] ${turn.role}: ${text}`);
  }

  return {
    transcript: clip(parts.join("\n\n"), input.maxChars),
    localCandidateTitles: [],
    localCandidateSummaries: "",
    mode: "full",
  };
}
