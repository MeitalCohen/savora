import { describe, expect, it } from "vitest";

import { parseRecipeCaption } from "./caption-parser";
import {
  ENGLISH_CAPTION,
  HEBREW_CAPTION,
  HUMMUS_CAPTION,
  UNSTRUCTURED_CAPTION,
} from "./test-fixtures";

describe("parseRecipeCaption — real Hebrew caption", () => {
  it("extracts the title, both sections, all ingredients, and both methods", () => {
    const result = parseRecipeCaption(HEBREW_CAPTION);
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.title).toBe("מתכון ללחמניות בשר הכי יפות וטעימות בעולם");
    expect(result.language).toBe("he");
    expect(result.sections).toEqual(["ללחמניות", "למילוי בשר"]);
    expect(result.warnings).toEqual([]);
    expect(result.ingredients).toHaveLength(15);
    expect(result.steps).toHaveLength(2);
  });

  it("keeps quantities, units, and the original wording", () => {
    const result = parseRecipeCaption(HEBREW_CAPTION);
    if (!result) throw new Error("expected a parse");

    expect(result.ingredients[0]).toMatchObject({ name: "קמח", quantity: "3 וחצי", unit: "כוסות" });
    expect(result.ingredients[0].notes).toContain("520 גרם");
    expect(result.ingredients[1]).toMatchObject({ name: "מים", quantity: "1.5", unit: "כוס" });
    expect(result.ingredients[3]).toMatchObject({ name: "סוכר", quantity: "1/4", unit: "כוס" });
    // A unit without a count stays unknown rather than becoming "1".
    expect(result.ingredients[4]).toMatchObject({ name: "שמרים", quantity: "", unit: "כף" });
    expect(result.ingredients[7]).toMatchObject({ name: "בשר טחון", quantity: "700", unit: "גר" });
    expect(result.ingredients[12]).toMatchObject({
      name: "פלפל שחור",
      quantity: "רבע",
      unit: "כף",
    });
  });

  it("tags each method with its section and keeps the text verbatim", () => {
    const result = parseRecipeCaption(HEBREW_CAPTION);
    if (!result) throw new Error("expected a parse");

    expect(result.steps[0].notes).toBe("ללחמניות");
    expect(result.steps[1].notes).toBe("למילוי בשר");
    expect(result.steps[0].text).toContain("במיקסר עם וו לישה");
    expect(result.steps[1].text).toContain("מטגנים במחבת");
  });

  it("drops hashtag lines", () => {
    const result = parseRecipeCaption(HEBREW_CAPTION);
    if (!result) throw new Error("expected a parse");
    const everything = [...result.steps.map((step) => step.text), result.description].join(" ");
    expect(everything).not.toContain("#ויראלי");
  });
});

describe("parseRecipeCaption — real hummus caption with leading-space bullets", () => {
  it("keeps every ingredient and does not turn the ingredient list into steps", () => {
    const result = parseRecipeCaption(HUMMUS_CAPTION);
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.ingredients).toHaveLength(6);
    expect(result.ingredients[0]).toMatchObject({
      name: "גרגירי חומוס מבושלים, לאחר השרייה ובישול",
      quantity: "450",
      unit: "גרם",
    });
    expect(result.ingredients.map((ingredient) => ingredient.name)).toContain(
      "מיץ מחצי לימון סחוט",
    );
    expect(result.ingredients[5]).toMatchObject({
      name: "קוביות קרח",
      quantity: "3–4",
    });

    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]?.text).toContain("נעביר אותם למג’ימיקס");
    expect(result.steps[0]?.text).not.toContain("450 גרם");
    expect(result.steps[0]?.text).not.toContain("לשמור את הסרטון");
    expect(result.warnings).toEqual([]);
  });
});

describe("parseRecipeCaption — combined headings", () => {
  it("parses Hebrew 'מצרכים ואופן הכנה' as ingredients followed by method", () => {
    const result = parseRecipeCaption(
      "חומוס ביתי\nמצרכים ואופן הכנה:\n2 כוסות גרגירי חומוס\n1 כפית מלח\nמערבבים הכל בבלנדר עד למרקם חלק.",
    );

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients.map((ingredient) => ingredient.name)).toEqual([
      "גרגירי חומוס",
      "מלח",
    ]);
    expect(result.steps.map((step) => step.text)).toEqual([
      "מערבבים הכל בבלנדר עד למרקם חלק.",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("parses English 'Ingredients and instructions'", () => {
    const result = parseRecipeCaption(
      "Quick hummus\nIngredients and instructions:\n2 cups chickpeas\n1 tsp salt\nBlend everything until smooth.",
    );

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients.map((ingredient) => ingredient.name)).toEqual([
      "chickpeas",
      "salt",
    ]);
    expect(result.steps.map((step) => step.text)).toEqual([
      "Blend everything until smooth.",
    ]);
  });
});

describe("parseRecipeCaption — structural fallback without headings", () => {
  it("uses a numbered method and quantity lines in Hebrew", () => {
    const result = parseRecipeCaption(
      "עוגה מהירה\n2 כוסות קמח\n1 כוס סוכר\n1. מערבבים את כל המצרכים.\n2. אופים 30 דקות.",
    );

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients).toHaveLength(2);
    expect(result.steps.map((step) => step.text)).toEqual([
      "מערבבים את כל המצרכים.",
      "אופים 30 דקות.",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("uses numbering on ingredient and method lines together in Hebrew", () => {
    const result = parseRecipeCaption(
      "עוגה מהירה\n1. 2 כוסות קמח\n2. 1 כוס סוכר\n3. מערבבים הכל.\n4. אופים 30 דקות.",
    );

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients).toHaveLength(2);
    expect(result.steps).toHaveLength(2);
  });

  it("uses a numbered method and quantity lines in English", () => {
    const result = parseRecipeCaption(
      "Quick cake\n2 cups flour\n1 cup sugar\n1. Mix everything.\n2. Bake for 30 minutes.",
    );

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients).toHaveLength(2);
    expect(result.steps.map((step) => step.text)).toEqual([
      "Mix everything.",
      "Bake for 30 minutes.",
    ]);
  });

  it("still returns null for promotional text with no ingredients or steps", () => {
    expect(
      parseRecipeCaption(
        "היום הכנתי משהו מטורף במטבח ופשוט חייבים לנסות 😍\nכל הסיפור התחיל מזה שנשאר לי קצת בצק.",
      ),
    ).toBeNull();
  });
});

describe("parseRecipeCaption — English caption", () => {
  it("handles bullets, 'Name: amount' lines, and numbered steps", () => {
    const result = parseRecipeCaption(ENGLISH_CAPTION);
    expect(result).not.toBeNull();
    if (!result) return;

    expect(result.title).toBe("Salmon Zucchini Roll Recipe 🥒");
    expect(result.language).toBe("en");
    expect(result.ingredients).toHaveLength(4);
    expect(result.steps).toHaveLength(4);

    expect(result.ingredients[0]).toMatchObject({ name: "Zucchini", quantity: "1" });
    expect(result.ingredients[0].notes).toContain("about 200 g");
    expect(result.ingredients[1]).toMatchObject({
      name: "Philadelphia cream cheese",
      quantity: "2",
      unit: "tablespoons",
    });
    expect(result.ingredients[3]).toMatchObject({ name: "Sun-dried tomatoes", quantity: "3–4" });

    expect(result.steps[0].text).toBe("Slice the zucchini into thin strips.");
    expect(result.steps[3].text).toBe("Roll tightly and slice before serving.");
  });
});

describe("parseRecipeCaption — structured-but-sparse captions", () => {
  it("parses a single-line caption separated by pipes", () => {
    const result = parseRecipeCaption(
      "עוגת שוקולד מהירה | מצרכים: 2 כוסות קמח | 1 כוס סוכר | 3 ביצים | אופן הכנה: לערבב הכל ולאפות 30 דקות",
    );

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients.length).toBeGreaterThanOrEqual(2);
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].text).toContain("לערבב");
  });

  it("warns when the caption has ingredients but no method", () => {
    const result = parseRecipeCaption("עוגה\nמצרכים:\n2 כוסות קמח\n1 כוס סוכר");

    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.ingredients).toHaveLength(2);
    expect(result.steps).toEqual([]);
    expect(result.warnings).toContain("no_instructions");
  });

  it("returns null when there is no recipe structure at all", () => {
    expect(parseRecipeCaption(UNSTRUCTURED_CAPTION)).toBeNull();
    expect(parseRecipeCaption("")).toBeNull();
  });

  it("returns null for a title with no content", () => {
    expect(parseRecipeCaption("סתם כותרת בלי כלום")).toBeNull();
  });
});
