import { describe, expect, it } from "vitest";

import { extractLocalConversation } from "./extract-local";
import { SAMPLE_TURNS } from "./test-fixtures";
import { normalizeTranscriptTurns, parsePastedTranscript } from "./transcript";

describe("conversation local extraction (validated sample shape)", () => {
  const transcript = normalizeTranscriptTurns(SAMPLE_TURNS, "paste");
  const result = extractLocalConversation(transcript);

  it("finds two distinct recipe candidates", () => {
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates.map((candidate) => candidate.title)).toEqual([
      "שעועית ירוקה מוקפצת עם שום ולימון",
      "רוטב סויה, שום ודבש",
    ]);
  });

  it("uses the assistant's heading as title, keeps ingredients/steps, and cuts trailing extras", () => {
    const beans = result.candidates[0];
    expect(beans).toBeDefined();
    if (!beans) return;

    expect(beans.versions).toHaveLength(1);
    const values = beans.versions[0]?.values;
    expect(values?.title).toBe("שעועית ירוקה מוקפצת עם שום ולימון");
    expect(values?.ingredients).toHaveLength(5);
    expect(values?.steps).toHaveLength(6);

    const allSteps = values?.steps.map((step) => step.text).join("\n") ?? "";
    expect(allSteps).not.toContain("תפוחי אדמה");
    expect(allSteps).not.toContain("טיפ");
    expect(allSteps).not.toContain("AsyncImage");
    expect(allSteps).not.toContain("<row");

    const allIngredients = values?.ingredients.map((item) => item.name).join("\n") ?? "";
    expect(allIngredients).not.toContain("badge");
    expect(allIngredients).not.toContain("15 דקות");
  });

  it("groups an explicitly requested alternative complete recipe as a variant version", () => {
    const sauce = result.candidates[1];
    expect(sauce).toBeDefined();
    if (!sauce) return;

    expect(sauce.versions).toHaveLength(2);
    expect(sauce.versions[0]?.values.title).toBe("רוטב שום, לימון וחרדל");
    expect(sauce.versions[0]?.values.steps).toHaveLength(4);
    expect(sauce.versions[1]?.kind).toBe("variant");
    expect(sauce.versions[1]?.values.title).toBe("רוטב סויה, שום ודבש");
    expect(sauce.versions[1]?.values.steps).toHaveLength(3);
    expect(sauce.versions[1]?.changeSummary.join(" ")).toContain("הכותרת שונתה");

    const firstSteps = sauce.versions[0]?.values.steps.map((step) => step.text).join("\n") ?? "";
    expect(firstSteps).not.toContain("רוטב בלסמי");
    expect(firstSteps).not.toContain("עשבי תיבול");
  });

  it("turns partial follow-up changes into proposals on the recipe being discussed", () => {
    const beans = result.candidates[0];
    expect(beans).toBeDefined();
    if (!beans) return;

    expect(beans.proposals.map((proposal) => proposal.title)).toEqual([
      "האם אפשר להכין את השעועית בנינג׳ה גריל או עדיפות למחבת?",
      "האם יש תחליף לשקדים",
      "מתי לקלות את השומשום?",
    ]);
    expect(beans.proposals.every((proposal) => proposal.patches.length === 0)).toBe(true);
    expect(result.candidates[1]?.proposals).toHaveLength(0);
  });
});

describe("transcript parsing and sanitization", () => {
  it("splits explicit role labels and strips ChatGPT component tags", () => {
    const parsed = parsePastedTranscript(
      `You said:
Can you give me a recipe?

ChatGPT said:
## Easy Pancakes

<AsyncImageGroup query={["pancakes"]} aspectRatio="5:4"/>
**Ingredients:**
- 2 cups flour
- 2 eggs

**Instructions:**
1. Mix everything.
2. Cook on a pan.

If you want, I can add blueberries.`,
    );

    expect(parsed.turns).toHaveLength(2);
    expect(parsed.turns[0]?.role).toBe("user");
    expect(parsed.turns[1]?.role).toBe("assistant");
    expect(parsed.turns[1]?.text).not.toContain("AsyncImageGroup");
  });

  it("treats unlabeled pasted text as a single unknown turn", () => {
    const parsed = parsePastedTranscript("## Soup\n**Ingredients:**\n- water\n\n**Instructions:**\n1. Boil.");
    expect(parsed.turns).toHaveLength(1);
    expect(parsed.turns[0]?.role).toBe("unknown");
  });
});
