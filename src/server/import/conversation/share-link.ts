import { z } from "zod";

import { ImportFailure, isImportFailure } from "../errors";
import { fetchJson, type FetchLike } from "../fetcher";
import { normalizeTranscriptTurns, type ConversationTranscript, type ConversationTurn } from "./transcript";

/**
 * ChatGPT public share links.
 *
 * The share HTML page is only an application shell; the public data it renders comes from
 * `https://chatgpt.com/backend-api/share/<conversationId>`. That endpoint is undocumented and may
 * change, so it is isolated here behind an injected fetcher and failure is reported as
 * CONVERSATION_UNAVAILABLE with a paste fallback.
 */

const SHARE_HOSTS = new Set(["chatgpt.com", "chat.openai.com", "www.chatgpt.com"]);

const shareMessageSchema = z
  .object({
    author: z.object({ role: z.string() }).partial().optional(),
    content: z
      .object({
        content_type: z.string().optional(),
        parts: z.array(z.unknown()).optional(),
      })
      .partial()
      .optional(),
    metadata: z
      .object({
        is_visually_hidden_from_conversation: z.boolean().optional(),
      })
      .partial()
      .optional(),
  })
  .partial();

const shareNodeSchema = z
  .object({
    message: shareMessageSchema.nullable().optional(),
    parent: z.string().nullable().optional(),
    children: z.array(z.string()).optional(),
  })
  .partial();

const sharePayloadSchema = z
  .object({
    title: z.string().nullable().optional(),
    linear_conversation: z.array(shareNodeSchema).optional(),
    mapping: z.record(z.string(), shareNodeSchema).optional(),
    current_node: z.string().nullable().optional(),
  })
  .passthrough();

export function chatGptShareConversationId(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!SHARE_HOSTS.has(host)) return null;

  const match = url.pathname.match(/^\/share\/([A-Za-z0-9-]+)\/?$/);
  return match?.[1] ?? null;
}

export function isChatGptShareUrl(rawUrl: string): boolean {
  return chatGptShareConversationId(rawUrl) !== null;
}

function messageText(message: z.infer<typeof shareMessageSchema>): string {
  const parts = message.content?.parts ?? [];
  const chunks: string[] = [];
  for (const part of parts) {
    if (typeof part === "string") chunks.push(part);
    else if (part && typeof part === "object" && "text" in part) {
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string") chunks.push(text);
    }
  }
  return chunks.join("\n").trim();
}

function extractTurns(payload: z.infer<typeof sharePayloadSchema>): ConversationTurn[] {
  const nodes = (() => {
    if (payload.linear_conversation && payload.linear_conversation.length > 0) {
      return payload.linear_conversation;
    }
    const mapping = payload.mapping;
    if (!mapping) return [];
    const ordered: z.infer<typeof shareNodeSchema>[] = [];
    let cursor: string | null | undefined = payload.current_node;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const node = mapping[cursor];
      if (!node) break;
      ordered.push(node);
      cursor = node.parent;
    }
    return ordered.reverse();
  })();

  const turns: ConversationTurn[] = [];
  for (const node of nodes) {
    const message = node.message;
    if (!message) continue;
    if (message.metadata?.is_visually_hidden_from_conversation === true) continue;
    const role = message.author?.role;
    if (role !== "user" && role !== "assistant") continue;
    const text = messageText(message);
    if (text === "") continue;
    turns.push({ index: turns.length, role, text });
  }
  return turns;
}

export async function fetchChatGptShare(
  rawUrl: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<ConversationTranscript> {
  const id = chatGptShareConversationId(rawUrl);
  if (!id) throw new ImportFailure("INVALID_URL", "VALIDATE_URL");

  const endpoint = `https://chatgpt.com/backend-api/share/${encodeURIComponent(id)}`;
  let text: string;
  try {
    const response = await fetchJson(endpoint, { fetchImpl: options.fetchImpl });
    text = response.text;
  } catch (error) {
    if (
      isImportFailure(error) &&
      (error.code === "INVALID_URL" || error.code === "BLOCKED_URL" || error.code === "UNSAFE_PORT")
    ) {
      throw error;
    }
    throw new ImportFailure("CONVERSATION_UNAVAILABLE", "FETCH_SOURCE");
  }

  let payload: z.infer<typeof sharePayloadSchema>;
  try {
    payload = sharePayloadSchema.parse(JSON.parse(text) as unknown);
  } catch {
    throw new ImportFailure("CONVERSATION_UNAVAILABLE", "FETCH_SOURCE");
  }

  const turns = extractTurns(payload);
  if (turns.length === 0) throw new ImportFailure("CONVERSATION_UNAVAILABLE", "FETCH_SOURCE");

  return normalizeTranscriptTurns(turns, "share", payload.title ?? null);
}
