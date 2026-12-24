import { describe, expect, it } from "vitest";

import { createDeepSeekExtractor } from "./deepseek";

const validResponse = {
  recipes: [
    {
      title: "Easy Soup",
      description: "",
      language: "en",
      ingredients: [{ name: "water", quantity: "1", unit: "cup", notes: "", isOptional: false, confidence: null }],
      steps: [{ text: "Boil.", durationMinutes: "", temperatureValue: "", temperatureUnit: "", notes: "" }],
      sourceTurnIndex: 1,
      warnings: [],
    },
  ],
  proposals: [],
};

function completion(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("DeepSeek conversation extractor", () => {
  it("calls the chat completions endpoint with JSON mode and validates the response", async () => {
    const captured: { url: string; body: unknown; authorization: string | null } = {
      url: "",
      body: null,
      authorization: null,
    };
    const extractor = createDeepSeekExtractor({
      apiKey: "test-key",
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        captured.url = String(url);
        captured.body = JSON.parse(String(init?.body));
        captured.authorization = headers.get("authorization");
        return completion(JSON.stringify(validResponse));
      }) as typeof fetch,
    });

    const result = await extractor.extractConversation({
      transcript: "[0] user: make soup\n\n[1] assistant: ...",
      localCandidateTitles: [],
      localCandidateSummaries: "",
    });

    expect(captured.url).toBe("https://api.deepseek.com/chat/completions");
    expect(captured.authorization).toBe("Bearer test-key");
    expect(captured.body).toMatchObject({
      model: "deepseek-flash",
      max_tokens: 2048,
      response_format: { type: "json_object" },
    });
    expect(result.recipes[0]?.title).toBe("Easy Soup");
  });

  it("parses provider token usage", async () => {
    const extractor = createDeepSeekExtractor({
      apiKey: "test-key",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(validResponse) } }],
            usage: {
              prompt_tokens: 1000,
              completion_tokens: 200,
              total_tokens: 1200,
              prompt_cache_hit_tokens: 300,
              prompt_cache_miss_tokens: 700,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    });

    const result = await extractor.extractConversation({
      transcript: "x",
      localCandidateTitles: [],
      localCandidateSummaries: "",
    });

    expect(result.usage).toEqual({
      inputTokens: 1000,
      outputTokens: 200,
      totalTokens: 1200,
      cacheHitTokens: 300,
      cacheMissTokens: 700,
    });
  });

  it("uses a shorter proposal-only system prompt", async () => {
    const prompts: string[] = [];
    const extractor = createDeepSeekExtractor({
      apiKey: "test-key",
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as {
          messages: Array<{ content: string }>;
        };
        prompts.push(body.messages[0]?.content ?? "");
        return completion(JSON.stringify({ proposals: [] }));
      }) as typeof fetch,
    });

    await extractor.extractConversation({
      transcript: "change context",
      localCandidateTitles: ["Soup"],
      localCandidateSummaries: "- Soup",
      mode: "proposals",
    });
    await extractor.extractConversation({
      transcript: "conversation",
      localCandidateTitles: [],
      localCandidateSummaries: "",
      mode: "full",
    });

    expect(prompts).toHaveLength(2);
    expect((prompts[0] ?? "").length).toBeLessThan((prompts[1] ?? "").length);
  });

  it("rejects invalid JSON content", async () => {
    const extractor = createDeepSeekExtractor({
      apiKey: "test-key",
      fetchImpl: (async () => completion("not json")) as typeof fetch,
    });
    await expect(
      extractor.extractConversation({
        transcript: "x",
        localCandidateTitles: [],
        localCandidateSummaries: "",
      }),
    ).rejects.toThrow("invalid JSON");
  });
});
