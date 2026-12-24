import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The public ChatGPT share that this regression fixture was captured from. */
export const SAMPLE_SHARE_URL =
  "https://chatgpt.com/share/0f1e2d3c-4b5a-4968-8776-655443322110?ogimg=plain";

export const SAMPLE_FIXTURE_PATH = fileURLToPath(
  new URL(
    "../fixtures/chatgpt-share-0f1e2d3c-4b5a-4968-8776-655443322110.json",
    import.meta.url,
  ),
);

type ShareMessage = {
  author?: { role?: string };
  content?: { parts?: unknown[] };
  metadata?: { is_visually_hidden_from_conversation?: boolean };
};

type ShareNode = { message?: ShareMessage | null };

type SharePayload = {
  title?: string;
  conversation_id?: string;
  linear_conversation?: ShareNode[];
};

export type SampleSharePayload = SharePayload;

/** The raw public share JSON saved from the ChatGPT share endpoint. */
export function loadSampleSharePayload(): SampleSharePayload {
  return JSON.parse(readFileSync(SAMPLE_FIXTURE_PATH, "utf8")) as SampleSharePayload;
}

/**
 * Turn the saved share payload into the text a user would paste, filtering the same way the
 * share-link adapter does (visible user/assistant text parts only, hidden/system turns dropped).
 */
export function sampleConversationPasteText(): string {
  const payload = loadSampleSharePayload();
  const turns: string[] = [];

  for (const node of payload.linear_conversation ?? []) {
    const message = node.message;
    if (!message) continue;
    if (message.metadata?.is_visually_hidden_from_conversation === true) continue;

    const role = message.author?.role;
    if (role !== "user" && role !== "assistant") continue;

    const text = (message.content?.parts ?? [])
      .filter((part): part is string => typeof part === "string")
      .join("\n")
      .trim();
    if (text === "") continue;

    turns.push(`${role === "user" ? "User" : "ChatGPT"}: ${text}`);
  }

  return turns.join("\n\n");
}

/** Titles the deterministic parser should find in the saved conversation. */
export const SAMPLE_RECIPES = {
  greenBeans: "שעועית ירוקה מוקפצת עם שום ולימון",
  sauceBase: "רוטב שום, לימון וחרדל",
  sauceLatest: "רוטב סויה, שום ודבש",
} as const;
