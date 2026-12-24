import { randomUUID } from "node:crypto";

import { diffVersions, summarizeDiff } from "./diff";
import type { CandidateVersion, ConversationCandidateDraft } from "./schemas";
import { segmentTurn } from "./segment";
import type { ConversationTranscript, ConversationTurn } from "./transcript";

export type LocalExtractionResult = {
  candidates: ConversationCandidateDraft[];
  extras: string[];
};

const MODIFICATION_INTENT =
  /(?:תחליף|להחליף|במקום|בלי|ללא|פחות|יותר|תוסיף|להוסיף|תוריד|להוריד|תשנה|לשנות|אפשר להכין|אפשר לעשות|מתי|איך לקלות|מה אם|האם אפשר|האם יש|instead|replace|substitut|without|less|more|add|remove|change|make it|can i|could i|how|when|what if|question)/i;

const ALTERNATIVE_INTENT =
  /(?:^|\s|[,.:;])(?:אחר|אחרת|וריאציה|גרסה|אפשרות אחרת|אפשרות נוספת|גרסה אחרת|another|alternative|alternatively|variant|different version|option)(?=\s|$|[,.:;])/i;

/** Decide whether a user turn asks for a modification, an alternative, or a new recipe. */
export function classifyIntent(text: string): "alternative" | "modification" | "none" {
  const value = text.trim();
  if (value === "") return "none";
  if (ALTERNATIVE_INTENT.test(value)) return "alternative";
  if (MODIFICATION_INTENT.test(value)) return "modification";
  return "none";
}

function normalizeTokens(text: string): string[] {
  const stop = new Set([
    "את",
    "של",
    "על",
    "עם",
    "או",
    "זה",
    "זו",
    "איך",
    "מה",
    "מתי",
    "האם",
    "יש",
    "אפשר",
    "עוד",
    "גם",
    "רק",
    "כל",
    "the",
    "and",
    "for",
    "with",
    "without",
    "from",
    "into",
    "this",
    "that",
    "these",
    "those",
    "have",
    "what",
    "when",
    "how",
    "can",
    "could",
    "make",
    "some",
    "more",
    "less",
    "another",
    "alternative",
    "instead",
    "recipe",
    "recipes",
  ]);

  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !stop.has(token));
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 3 || b.length < 3) return false;
  return a.includes(b) || b.includes(a);
}

function scoreForCandidate(
  candidate: ConversationCandidateDraft,
  queryTokens: string[],
): number {
  const latest = candidate.versions[candidate.versions.length - 1];
  if (!latest) return 0;
  const titleTokens = normalizeTokens(latest.values.title);
  const ingredientTokens = latest.values.ingredients.flatMap((ingredient) =>
    normalizeTokens(ingredient.name),
  );
  const proposalTokens = candidate.proposals.flatMap((proposal) =>
    normalizeTokens(`${proposal.userRequestExcerpt} ${proposal.assistantResponseExcerpt}`),
  );

  let score = 0;
  for (const token of queryTokens) {
    if (titleTokens.some((candidateToken) => tokensMatch(token, candidateToken))) score += 3;
    else if (ingredientTokens.some((candidateToken) => tokensMatch(token, candidateToken))) score += 1;
    else if (proposalTokens.some((candidateToken) => tokensMatch(token, candidateToken))) score += 0.5;
  }
  return score;
}

function pickTargetCandidate(
  candidates: ConversationCandidateDraft[],
  active: ConversationCandidateDraft | null,
  query: string,
): ConversationCandidateDraft | null {
  if (candidates.length === 0) return null;
  const tokens = normalizeTokens(query);
  let best: ConversationCandidateDraft | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    let score = scoreForCandidate(candidate, tokens);
    if (candidate === active) score += 0.25;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : active;
}

function excerpt(text: string, max: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length <= max ? normalized : `${normalized.slice(0, max - 1)}…`;
}

function makeVersion(
  values: CandidateVersion["values"],
  sourceTurnIndex: number,
  kind: CandidateVersion["kind"],
  diff: CandidateVersion["diff"],
  changeSummary: string[],
): CandidateVersion {
  return {
    id: randomUUID(),
    values,
    warnings: [],
    sourceTurnIndex,
    origin: "local",
    kind,
    changeSummary,
    diff,
  };
}

/**
 * Deterministic extraction of recipe candidates, versions and partial-change proposals.
 *
 * It never invents values: every recipe field comes from parseRecipeCaption(). Full restated
 * recipes become versions/variants; follow-up messages that only describe a change become
 * ChangeProposal entries with empty patches (AI fills patches when configured, otherwise the
 * user can turn them into notes).
 */
export function extractLocalConversation(transcript: ConversationTranscript): LocalExtractionResult {
  const candidates: ConversationCandidateDraft[] = [];
  const extras: string[] = [];
  let activeCandidate: ConversationCandidateDraft | null = null;
  let pendingUserTurn: ConversationTurn | null = null;

  for (const turn of transcript.turns) {
    if (turn.role === "user") {
      pendingUserTurn = turn;
      continue;
    }

    const segmentation = segmentTurn(turn.text, turn.index);
    extras.push(...segmentation.extras);

    if (segmentation.recipes.length > 0) {
      for (const occurrence of segmentation.recipes) {
        const userText = pendingUserTurn?.text ?? "";
        const intent = classifyIntent(userText);
        const query = `${userText} ${turn.text}`;
        let target: ConversationCandidateDraft | null = null;

        if (intent === "alternative" || intent === "modification") {
          target = pickTargetCandidate(candidates, activeCandidate, query);
        } else {
          // No explicit request: group only an exact title match or a strong ingredient overlap.
          const title = occurrence.title.trim().toLowerCase();
          const ingredientNames = new Set(
            occurrence.values.ingredients.map((ingredient) => ingredient.name.trim().toLowerCase()),
          );
          for (const candidate of candidates) {
            const latest = candidate.versions[candidate.versions.length - 1];
            if (!latest) continue;
            const sameTitle = latest.values.title.trim().toLowerCase() === title;
            const existingNames = new Set(
              latest.values.ingredients.map((ingredient) => ingredient.name.trim().toLowerCase()),
            );
            const shared = [...ingredientNames].filter((name) => existingNames.has(name)).length;
            const union = new Set([...ingredientNames, ...existingNames]).size;
            const overlap = union === 0 ? 0 : shared / union;
            if (sameTitle || (overlap >= 0.5 && title !== "")) target = candidate;
          }
        }

        if (!target) {
          const version = makeVersion(occurrence.values, turn.index, "base", null, []);
          const candidate: ConversationCandidateDraft = {
            id: randomUUID(),
            title: occurrence.title,
            versions: [version],
            proposals: [],
            warnings: [...occurrence.warnings],
          };
          candidates.push(candidate);
          activeCandidate = candidate;
          continue;
        }

        const latest = target.versions[target.versions.length - 1];
        if (!latest) continue;
        const diff = diffVersions(latest.values, occurrence.values);
        const summary = summarizeDiff(diff);
        if (summary.length === 0) continue;

        const kind = intent === "alternative" ? "variant" : "revision";
        const version = makeVersion(occurrence.values, turn.index, kind, diff, summary);
        target.versions.push(version);
        target.title = occurrence.title;
        target.warnings = [...new Set([...target.warnings, ...occurrence.warnings])];
        activeCandidate = target;
      }

      pendingUserTurn = null;
      continue;
    }

    // No complete recipe in this assistant message. If the user asked for a change, attach a
    // proposal to the recipe being discussed (which is not always the most recent recipe).
    if (
      pendingUserTurn &&
      candidates.length > 0 &&
      classifyIntent(pendingUserTurn.text) !== "none" &&
      turn.text.trim() !== ""
    ) {
      const target = pickTargetCandidate(
        candidates,
        activeCandidate,
        `${pendingUserTurn.text} ${turn.text}`,
      );
      if (target) {
        target.proposals.push({
          id: randomUUID(),
          title: excerpt(pendingUserTurn.text, 80) || "שינוי אפשרי",
          summary: "זוהה שינוי אפשרי בהמשך השיחה — דרושה בדיקה.",
          sourceTurnIndices: [pendingUserTurn.index, turn.index],
          userRequestExcerpt: excerpt(pendingUserTurn.text, 500),
          assistantResponseExcerpt: excerpt(turn.text, 1200),
          origin: "local",
          status: "PENDING",
          patches: [],
        });
        activeCandidate = target;
      }
    }

    pendingUserTurn = null;
  }

  return { candidates, extras };
}
