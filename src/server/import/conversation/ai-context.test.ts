import { describe, expect, it } from "vitest";

import { buildConversationAIContext, compactTextForAI } from "./ai-context";
import { extractLocalConversation } from "./extract-local";
import { SAMPLE_TURNS } from "./test-fixtures";
import { normalizeTranscriptTurns } from "./transcript";

describe("compactTextForAI", () => {
  it("strips Markdown, links, URLs, component tags and boilerplate", () => {
    const compact = compactTextForAI(
      `## Easy Soup\n\n<AsyncImageGroup query={["soup"]} />\n**Ingredients:**\n- 2 cups [water](https://example.com)\n- more at https://example.com/long\n- ![dish](https://example.com/dish.png)\n- <img src="data:image/png;base64,AAAA" />\n- [report.pdf](sandbox:/mnt/data/report.pdf)\n- data:image/png;base64,BBBB\n\n1. **Boil** everything.\n\nLet me know if you want changes!\nבתיאבון! ❤️\n---`,
    );

    expect(compact).toContain("Easy Soup");
    expect(compact).toContain("Ingredients:");
    expect(compact).toContain("2 cups water");
    expect(compact).toContain("1. Boil everything.");
    expect(compact).not.toContain("AsyncImageGroup");
    expect(compact).not.toContain("https://");
    expect(compact).not.toContain("base64");
    expect(compact).not.toContain("<img");
    expect(compact).not.toContain("sandbox:");
    expect(compact).not.toContain("**");
    expect(compact).not.toContain("##");
    expect(compact).not.toContain("Let me know");
    expect(compact).not.toContain("בתיאבון");
  });

  it("respects the character cap", () => {
    expect(compactTextForAI("a".repeat(500), 100).length).toBeLessThanOrEqual(100);
  });
});

describe("buildConversationAIContext", () => {
  const transcript = normalizeTranscriptTurns(SAMPLE_TURNS, "paste");
  const local = extractLocalConversation(transcript);
  const fullText = transcript.turns.map((turn) => turn.text).join("\n");

  it("sends only the affected recipe and change excerpts when partial changes need AI", () => {
    const context = buildConversationAIContext({ transcript, local, maxChars: 12_000 });

    expect(context.localCandidateTitles).toEqual(["שעועית ירוקה מוקפצת עם שום ולימון"]);
    expect(context.transcript).toContain("Existing recipe candidate: שעועית ירוקה מוקפצת עם שום ולימון");
    expect(context.transcript).toContain("Unresolved change: האם יש תחליף לשקדים");
    expect(context.transcript).toContain("Assistant answered:");
    expect(context.transcript).not.toContain("רוטב שום, לימון וחרדל");
    expect(context.transcript).not.toContain("רוטב סויה, שום ודבש");
    expect(context.transcript.length).toBeLessThan(fullText.length);
    expect(context.mode).toBe("proposals");
  });

  it("falls back to a compact transcript when no local recipes exist", () => {
    const noRecipes = normalizeTranscriptTurns(
      [
        {
          index: 0,
          role: "user",
          text: "Can you give me a recipe?",
        },
        {
          index: 1,
          role: "assistant",
          text: "## Soup\n\n**Ingredients:**\n- 2 cups water\n\n**Instructions:**\n1. Boil.\n\nLet me know if you want more.",
        },
      ],
      "paste",
    );
    const context = buildConversationAIContext({
      transcript: noRecipes,
      local: { candidates: [], extras: [] },
      maxChars: 12_000,
    });

    expect(context.transcript).toContain("[0] user: Can you give me a recipe?");
    expect(context.transcript).toContain("[1] assistant: Soup");
    expect(context.transcript).not.toContain("##");
    expect(context.transcript).not.toContain("**");
    expect(context.transcript).not.toContain("Let me know");
    expect(context.mode).toBe("full");
  });

  it("caps the focused context to the configured limit", () => {
    const context = buildConversationAIContext({ transcript, local, maxChars: 200 });
    expect(context.transcript.length).toBeLessThanOrEqual(200);
  });
});
