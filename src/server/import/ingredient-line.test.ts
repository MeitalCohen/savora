import { describe, expect, it } from "vitest";

import { parseIngredientLine } from "./ingredient-line";

describe("parseIngredientLine", () => {
  it("parses English quantity + unit + name", () => {
    expect(parseIngredientLine("2 cups flour")).toMatchObject({
      name: "flour",
      quantity: "2",
      unit: "cups",
      notes: null,
      confidence: "HIGH",
    });
    expect(parseIngredientLine("1.5 tbsp olive oil")).toMatchObject({
      name: "olive oil",
      quantity: "1.5",
      unit: "tbsp",
    });
  });

  it("parses Hebrew quantity + unit + name", () => {
    expect(parseIngredientLine("2 כוסות קמח")).toMatchObject({
      name: "קמח",
      quantity: "2",
      unit: "כוסות",
      confidence: "HIGH",
    });
    expect(parseIngredientLine('1 ק"ג תפוחי אדמה')).toMatchObject({
      name: "תפוחי אדמה",
      quantity: "1",
      unit: 'ק"ג',
    });
    expect(parseIngredientLine("200 גרם שוקולד")).toMatchObject({
      name: "שוקולד",
      quantity: "200",
      unit: "גרם",
    });
  });

  it("keeps fractions verbatim so the domain can preserve the wording", () => {
    expect(parseIngredientLine("1/2 כוס סוכר")).toMatchObject({
      name: "סוכר",
      quantity: "1/2",
      unit: "כוס",
    });
    expect(parseIngredientLine("1 1/2 cups milk")).toMatchObject({
      name: "milk",
      quantity: "1 1/2",
      unit: "cups",
    });
    expect(parseIngredientLine("½ כפית מלח")).toMatchObject({
      name: "מלח",
      quantity: "½",
      unit: "כפית",
    });
  });

  it("keeps a range as text instead of averaging it", () => {
    expect(parseIngredientLine("2-3 שיני שום")).toMatchObject({
      quantity: "2-3",
      unit: "שיני",
      name: "שום",
      confidence: "HIGH",
    });
  });

  it("keeps a range unknown when no unit follows", () => {
    expect(parseIngredientLine("2-3 ביצים")).toMatchObject({
      quantity: "2-3",
      unit: null,
      name: "ביצים",
      confidence: "MEDIUM",
    });
  });

  it("never invents a quantity when the line has none", () => {
    // "חופן" is a unit without a count: the wording is preserved, the number stays unknown.
    expect(parseIngredientLine("חופן מלח")).toMatchObject({
      name: "מלח",
      quantity: null,
      unit: "חופן",
      confidence: "LOW",
    });
    expect(parseIngredientLine("מלח לפי הטעם")).toMatchObject({
      name: "מלח לפי הטעם",
      quantity: null,
    });
  });

  it("recognizes a unit-only line without inventing an amount", () => {
    expect(parseIngredientLine("כוס שמן")).toMatchObject({
      name: "שמן",
      quantity: null,
      unit: "כוס",
      confidence: "LOW",
    });
  });

  it("parses the Hebrew idioms from a real Facebook caption", () => {
    // "three and a half cups of flour (520 g)"
    expect(parseIngredientLine("3 וחצי כוסות קמח (520 גרם)")).toMatchObject({
      name: "קמח",
      quantity: "3 וחצי",
      unit: "כוסות",
      notes: "520 גרם",
      confidence: "HIGH",
    });
    // unit-first idiom: "a cup and a half of water"
    expect(parseIngredientLine("כוס וחצי מים ( 250 מ״ל )")).toMatchObject({
      name: "מים",
      quantity: "1.5",
      unit: "כוס",
      notes: "250 מ״ל",
    });
    expect(parseIngredientLine("רבע כף פלפל שחור")).toMatchObject({
      name: "פלפל שחור",
      quantity: "רבע",
      unit: "כף",
    });
    expect(parseIngredientLine("3 שיני שום קצוצות")).toMatchObject({
      name: "שום קצוצות",
      quantity: "3",
      unit: "שיני",
    });
    expect(parseIngredientLine("כף שמרים")).toMatchObject({
      name: "שמרים",
      quantity: null,
      unit: "כף",
    });
    expect(parseIngredientLine("700 גר בשר טחון")).toMatchObject({
      name: "בשר טחון",
      quantity: "700",
      unit: "גר",
    });
  });

  it("normalizes Hebrew quotes when matching units", () => {
    expect(parseIngredientLine("1 מ״ל תמצית וניל")).toMatchObject({
      name: "תמצית וניל",
      quantity: "1",
      unit: "מ״ל",
    });
  });

  it("moves parenthetical text into notes", () => {
    expect(parseIngredientLine("2 tablespoons olive oil (30 ml)")).toMatchObject({
      name: "olive oil",
      quantity: "2",
      unit: "tablespoons",
      notes: "30 ml",
    });
    expect(parseIngredientLine("1 כוס קמח (מנופה)")).toMatchObject({
      name: "קמח",
      notes: "מנופה",
    });
  });

  it("treats an unknown word after the quantity as part of the name", () => {
    expect(parseIngredientLine("3 large eggs, beaten")).toMatchObject({
      quantity: "3",
      unit: null,
      name: "large eggs, beaten",
      confidence: "MEDIUM",
    });
  });

  it("cleans punctuation between unit and name", () => {
    expect(parseIngredientLine("2 cups, flour")).toMatchObject({ name: "flour", unit: "cups" });
  });

  it("handles empty input without throwing", () => {
    expect(parseIngredientLine("   ")).toMatchObject({ name: "", quantity: null, confidence: "LOW" });
  });
});
