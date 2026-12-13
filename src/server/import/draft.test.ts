import { describe, expect, it } from "vitest";

import {
  buildDraftValues,
  extractServings,
  flattenInstructions,
  normalizeLanguage,
  stripHtml,
} from "./draft";
import type { JsonLdRecipe } from "./jsonld";

const fullRecipe: JsonLdRecipe = {
  name: "עוגת תפוזים",
  description: "עוגה <b>בחושה</b> וקלה",
  recipeYield: "8 servings",
  prepTime: "PT15M",
  cookTime: "PT45M",
  totalTime: "PT1H",
  inLanguage: "he-IL",
  author: { "@type": "Person", name: "סבתא" },
  recipeIngredient: ["2 כוסות קמח", "1/2 כוס סוכר", "חופן מלח", "אבקת אפייה (אופציונלי)"],
  recipeInstructions: [
    { "@type": "HowToStep", text: "מערבבים את המצרכים היבשים." },
    {
      "@type": "HowToSection",
      name: "לאפייה",
      itemListElement: [
        { "@type": "HowToStep", text: "מוזגים לתבנית." },
        { "@type": "HowToStep", text: "אופים 45 דקות." },
      ],
    },
  ],
};

describe("buildDraftValues", () => {
  it("maps Schema.org fields onto form values without inventing anything", () => {
    const draft = buildDraftValues({
      recipe: fullRecipe,
      pageTitle: "כותרת עמוד",
      pageUrl: "https://www.example.com/cake",
      htmlLang: "en",
    });

    expect(draft).not.toBeNull();
    if (!draft) return;

    const { values } = draft;
    expect(values.title).toBe("עוגת תפוזים");
    expect(values.description).toBe("עוגה בחושה וקלה");
    expect(values.status).toBe("NEEDS_REVIEW");
    expect(values.language).toBe("he");
    expect(values.prepTime).toBe("15");
    expect(values.cookTime).toBe("45");
    expect(values.totalTime).toBe("60");
    expect(values.servings).toBe("8");
    expect(values.sourceUrl).toBe("https://www.example.com/cake");
    expect(draft.author).toBe("סבתא");

    expect(values.ingredients).toHaveLength(4);
    expect(values.ingredients[0]).toMatchObject({ name: "קמח", quantity: "2", unit: "כוסות" });
    expect(values.ingredients[1]).toMatchObject({ name: "סוכר", quantity: "1/2", unit: "כוס" });
    // Unknown amount is preserved as text, not guessed.
    expect(values.ingredients[2]).toMatchObject({ name: "מלח", quantity: "", unit: "חופן" });
    expect(values.ingredients[3]).toMatchObject({ name: "אבקת אפייה", isOptional: true });

    expect(values.steps).toHaveLength(3);
    expect(values.steps[0]).toMatchObject({ text: "מערבבים את המצרכים היבשים.", notes: "" });
    expect(values.steps[1]).toMatchObject({ text: "מוזגים לתבנית.", notes: "לאפייה" });
    expect(draft.counts).toEqual({ ingredients: 4, steps: 3 });
    expect(draft.warnings).toEqual([]);
  });

  it("falls back to the page title and refuses to build a nameless draft", () => {
    const withPageTitle = buildDraftValues({
      recipe: { recipeIngredient: ["מלח"] },
      pageTitle: "מתכון מהעמוד",
      pageUrl: "https://example.com/x",
      htmlLang: null,
    });
    expect(withPageTitle?.values.title).toBe("מתכון מהעמוד");

    const nameless = buildDraftValues({
      recipe: { recipeIngredient: ["מלח"] },
      pageTitle: null,
      pageUrl: "https://example.com/x",
      htmlLang: null,
    });
    expect(nameless).toBeNull();
  });

  it("reports empty sections as warnings instead of filling them", () => {
    const draft = buildDraftValues({
      recipe: { name: "רק שם" },
      pageTitle: null,
      pageUrl: "https://example.com/x",
      htmlLang: "en",
    });

    expect(draft?.values.ingredients).toEqual([]);
    expect(draft?.values.steps).toEqual([]);
    expect(draft?.values.prepTime).toBe("");
    expect(draft?.warnings).toEqual(["no_ingredients", "no_instructions", "no_times"]);
  });
});

describe("flattenInstructions", () => {
  it("handles a single string", () => {
    expect(flattenInstructions("לערבב הכל.").map((step) => step.text)).toEqual(["לערבב הכל."]);
  });

  it("handles an array of strings", () => {
    expect(flattenInstructions(["אחד", "", "שניים"]).map((step) => step.text)).toEqual([
      "אחד",
      "שניים",
    ]);
  });

  it("keeps section names as notes and preserves order", () => {
    const steps = flattenInstructions([
      { "@type": "HowToSection", name: "בצק", itemListElement: ["ללוש"] },
      { "@type": "HowToSection", name: "מילוי", itemListElement: [{ text: "לערבב" }] },
    ]);

    expect(steps.map((step) => [step.text, step.notes])).toEqual([
      ["ללוש", "בצק"],
      ["לערבב", "מילוי"],
    ]);
  });

  it("returns nothing for empty input", () => {
    expect(flattenInstructions(null)).toEqual([]);
    expect(flattenInstructions([])).toEqual([]);
  });
});

describe("extractServings", () => {
  it("keeps the number-ish part", () => {
    expect(extractServings("8 servings")).toBe("8");
    expect(extractServings(8)).toBe("8");
    expect(extractServings(["6"])).toBe("6");
    expect(extractServings("4-6")).toBe("4-6");
    expect(extractServings("Serves 4 people")).toBe("4");
  });

  it("returns null rather than guessing", () => {
    expect(extractServings(undefined)).toBeNull();
    expect(extractServings("many")).toBeNull();
  });
});

describe("normalizeLanguage", () => {
  it("prefers the JSON-LD value and shortens regions", () => {
    expect(normalizeLanguage("he-IL", "en")).toBe("he");
    expect(normalizeLanguage(["en-GB"], null)).toBe("en");
    expect(normalizeLanguage("Russian", null)).toBe("ru");
  });

  it("maps language names to codes and defaults to Hebrew", () => {
    expect(normalizeLanguage({ name: "Hebrew" }, null)).toBe("he");
    expect(normalizeLanguage({ name: "English" }, "he")).toBe("en");
    expect(normalizeLanguage(null, "ar")).toBe("ar");
    expect(normalizeLanguage(null, null)).toBe("he");
    expect(normalizeLanguage("", "  ")).toBe("he");
  });
});

describe("stripHtml", () => {
  it("strips tags and collapses whitespace", () => {
    expect(stripHtml("<p>שלום   <b>עולם</b></p>")).toBe("שלום עולם");
    expect(stripHtml("טקסט נקי")).toBe("טקסט נקי");
    expect(stripHtml("")).toBe("");
  });
});
