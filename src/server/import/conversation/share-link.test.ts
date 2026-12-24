import { describe, expect, it } from "vitest";

import { ImportFailure } from "../errors";
import type { FetchLike, FetchResponseLike } from "../fetcher";
import { chatGptShareConversationId, fetchChatGptShare, isChatGptShareUrl } from "./share-link";

function fakeResponse(body: string, status = 200): FetchResponseLike {
  return {
    status,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type" ? "application/json; charset=utf-8" : null,
    },
    body: new Response(body).body as ReadableStream<Uint8Array>,
  };
}

const URL =
  "https://chatgpt.com/share/0f1e2d3c-4b5a-4968-8776-655443322110?ogimg=plain";

const payload = {
  title: "Sample chat",
  linear_conversation: [
    {
      message: {
        author: { role: "system" },
        content: { content_type: "text", parts: ["system prompt"] },
      },
    },
    {
      message: {
        author: { role: "user" },
        content: { content_type: "text", parts: ["make a recipe"] },
      },
    },
    {
      message: {
        author: { role: "assistant" },
        content: { content_type: "text", parts: ["## Soup\n**Ingredients:**\n- water"] },
      },
    },
    {
      message: {
        author: { role: "assistant" },
        metadata: { is_visually_hidden_from_conversation: true },
        content: { content_type: "text", parts: ["hidden"] },
      },
    },
    {
      message: {
        author: { role: "assistant" },
        content: {
          content_type: "multimodal_text",
          parts: [
            { content_type: "image_asset_pointer", asset_pointer: "file-service://x" },
            "visible text",
          ],
        },
      },
    },
  ],
};

describe("ChatGPT share URL recognition", () => {
  it("extracts the conversation id and ignores the query string", () => {
    expect(chatGptShareConversationId(URL)).toBe("0f1e2d3c-4b5a-4968-8776-655443322110");
    expect(isChatGptShareUrl(URL)).toBe(true);
    expect(isChatGptShareUrl("https://chatgpt.com/c/not-a-share")).toBe(false);
    expect(isChatGptShareUrl("https://example.com/share/123")).toBe(false);
  });
});

describe("fetchChatGptShare", () => {
  it("fetches the public share JSON endpoint and filters hidden/non-text/system messages", async () => {
    let requested = "";
    const fetchImpl: FetchLike = async (url) => {
      requested = url.toString();
      return fakeResponse(JSON.stringify(payload));
    };

    const transcript = await fetchChatGptShare(URL, { fetchImpl });

    expect(requested).toBe(
      "https://chatgpt.com/backend-api/share/0f1e2d3c-4b5a-4968-8776-655443322110",
    );
    expect(transcript.title).toBe("Sample chat");
    expect(transcript.sourceKind).toBe("share");
    expect(transcript.turns.map((turn) => turn.role)).toEqual(["user", "assistant", "assistant"]);
    expect(transcript.turns.map((turn) => turn.text)).toEqual([
      "make a recipe",
      "## Soup\n**Ingredients:**\n- water",
      "visible text",
    ]);
  });

  it("maps HTTP failures to CONVERSATION_UNAVAILABLE", async () => {
    const fetchImpl: FetchLike = async () => fakeResponse("nope", 404);
    await expect(fetchChatGptShare(URL, { fetchImpl })).rejects.toMatchObject({
      code: "CONVERSATION_UNAVAILABLE",
    });
  });

  it("maps malformed JSON to CONVERSATION_UNAVAILABLE", async () => {
    const fetchImpl: FetchLike = async () => fakeResponse("not json");
    await expect(fetchChatGptShare(URL, { fetchImpl })).rejects.toMatchObject({
      code: "CONVERSATION_UNAVAILABLE",
    });
  });

  it("rejects non-share URLs before any request", async () => {
    const fetchImpl = async (): Promise<FetchResponseLike> => {
      throw new Error("should not be called");
    };
    await expect(
      fetchChatGptShare("https://chatgpt.com/c/123", { fetchImpl }),
    ).rejects.toBeInstanceOf(ImportFailure);
  });
});
