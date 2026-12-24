import { sanitizeChatGptText, stripInlineMarkdown } from "./sanitize";

export type ConversationRole = "user" | "assistant" | "unknown";

export type ConversationTurn = {
  index: number;
  role: ConversationRole;
  text: string;
};

export type ConversationTranscript = {
  turns: ConversationTurn[];
  sourceKind: "paste" | "share";
  title: string | null;
};

type RoleLabel = { role: Exclude<ConversationRole, "unknown">; remainder: string };

const ROLE_LABEL = /^(You said|You|User|ChatGPT said|ChatGPT|Assistant|אתה|אני|משתמש|צ['׳]אט\s*GPT|GPT|עוזר)\s*:\s*(.*)$/i;

function matchRoleLabel(line: string): RoleLabel | null {
  // Match on the plain text so Markdown bold around the label (`**ChatGPT said:**`) works.
  const plain = stripInlineMarkdown(line);
  const match = plain.match(ROLE_LABEL);
  if (!match) return null;

  const raw = (match[1] ?? "").toLowerCase();
  const remainder = (match[2] ?? "").trim();
  const isUser = /^(you|user|אתה|אני|משתמש)$/i.test(raw) || raw.startsWith("you ");
  return { role: isUser ? "user" : "assistant", remainder };
}

function normalizeTurns(turns: ConversationTurn[]): ConversationTurn[] {
  const normalized: ConversationTurn[] = [];
  for (const turn of turns) {
    const text = sanitizeChatGptText(turn.text);
    if (text === "") continue;
    normalized.push({ index: normalized.length, role: turn.role, text });
  }
  return normalized;
}

/**
 * Split pasted conversation text into turns. Role labels are optional: when none are present the
 * whole paste is one `unknown` turn and extraction relies on recipe section headings.
 */
export function parsePastedTranscript(raw: string, sourceKind: "paste" | "share" = "paste"): ConversationTranscript {
  const cleaned = sanitizeChatGptText(raw);
  const lines = cleaned.split("\n");

  const turns: ConversationTurn[] = [];
  let current: { role: ConversationRole; lines: string[] } | null = null;

  for (const line of lines) {
    const label = matchRoleLabel(line);
    if (label) {
      if (current) turns.push({ index: 0, role: current.role, text: current.lines.join("\n") });
      current = { role: label.role, lines: label.remainder === "" ? [] : [label.remainder] };
      continue;
    }
    if (!current) continue; // text before the first role label is chat chrome
    current.lines.push(line);
  }

  if (current) turns.push({ index: 0, role: current.role, text: current.lines.join("\n") });

  if (turns.length === 0) {
    return {
      turns: normalizeTurns([{ index: 0, role: "unknown", text: cleaned }]),
      sourceKind,
      title: null,
    };
  }

  return {
    turns: normalizeTurns(turns),
    sourceKind,
    title: null,
  };
}

/** Normalize turns that were already extracted (e.g. from a share JSON payload). */
export function normalizeTranscriptTurns(
  turns: ConversationTurn[],
  sourceKind: "paste" | "share",
  title: string | null = null,
): ConversationTranscript {
  return { turns: normalizeTurns(turns), sourceKind, title };
}
