import { describe, expect, it } from "vitest";

import { formatIngredientAmount, formatQuantity, parseQuantity } from "@/lib/quantity";

describe("parseQuantity", () => {
  it("treats empty input as unknown, not zero", () => {
    expect(parseQuantity("")).toEqual({ quantity: null, originalQuantityText: null });
    expect(parseQuantity("   ")).toEqual({ quantity: null, originalQuantityText: null });
    expect(parseQuantity(null)).toEqual({ quantity: null, originalQuantityText: null });
  });

  it("parses plain decimal quantities and drops the redundant raw text", () => {
    expect(parseQuantity("2")).toEqual({ quantity: 2, originalQuantityText: null });
    expect(parseQuantity("1.5")).toEqual({ quantity: 1.5, originalQuantityText: null });
    expect(parseQuantity("1,5")).toEqual({ quantity: 1.5, originalQuantityText: null });
    expect(parseQuantity(" 250 ")).toEqual({ quantity: 250, originalQuantityText: null });
  });

  it("parses fractions and keeps the original wording", () => {
    expect(parseQuantity("1/2")).toEqual({ quantity: 0.5, originalQuantityText: "1/2" });
    expect(parseQuantity("3/4")).toEqual({ quantity: 0.75, originalQuantityText: "3/4" });
    expect(parseQuantity("1 1/2")).toEqual({ quantity: 1.5, originalQuantityText: "1 1/2" });
    expect(parseQuantity("½")).toEqual({ quantity: 0.5, originalQuantityText: "½" });
  });

  it("parses Hebrew fraction words and keeps the original wording", () => {
    expect(parseQuantity("3 וחצי")).toEqual({ quantity: 3.5, originalQuantityText: "3 וחצי" });
    expect(parseQuantity("2 ורבע")).toEqual({ quantity: 2.25, originalQuantityText: "2 ורבע" });
    expect(parseQuantity("חצי")).toEqual({ quantity: 0.5, originalQuantityText: "חצי" });
    expect(parseQuantity("רבע")).toEqual({ quantity: 0.25, originalQuantityText: "רבע" });
  });

  it("does not mistake words that merely start like a fraction for one", () => {
    expect(parseQuantity("חציל")).toEqual({ quantity: null, originalQuantityText: "חציל" });
    expect(parseQuantity("רבעי עגבניות")).toEqual({
      quantity: null,
      originalQuantityText: "רבעי עגבניות",
    });
  });

  it("never invents a number for ambiguous wording", () => {
    expect(parseQuantity("חופן")).toEqual({ quantity: null, originalQuantityText: "חופן" });
    expect(parseQuantity("2-3")).toEqual({ quantity: null, originalQuantityText: "2-3" });
    expect(parseQuantity("לפי הטעם")).toEqual({
      quantity: null,
      originalQuantityText: "לפי הטעם",
    });
    expect(parseQuantity("1/0")).toEqual({ quantity: null, originalQuantityText: "1/0" });
  });
});

describe("formatQuantity", () => {
  it("prefers the original wording", () => {
    expect(formatQuantity("0.5", "1/2")).toBe("1/2");
  });

  it("renders numbers without trailing zeros", () => {
    expect(formatQuantity("2", null)).toBe("2");
    expect(formatQuantity("1.500", null)).toBe("1.5");
    expect(formatQuantity(null, null)).toBe("");
  });
});

describe("formatIngredientAmount", () => {
  it("joins amount and unit, skipping missing parts", () => {
    expect(formatIngredientAmount("2", null, "כוס")).toBe("2 כוס");
    expect(formatIngredientAmount(null, "חופן", null)).toBe("חופן");
    expect(formatIngredientAmount(null, null, "מלח")).toBe("מלח");
    expect(formatIngredientAmount(null, null, null)).toBe("");
  });
});
