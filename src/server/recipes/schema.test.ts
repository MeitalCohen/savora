import { describe, expect, it } from "vitest";

import { he } from "@/lib/i18n/he";

import {
  isHttpUrl,
  parseCookingAttemptFormData,
  parseLibraryQuery,
  parseRecipeFormData,
} from "./schema";

function recipeForm(
  fields: Record<string, string> = {},
  ingredients: unknown[] = [],
  steps: unknown[] = [],
): FormData {
  const form = new FormData();
  const values = { title: "עוגת תפוזים", ...fields };
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  form.set("ingredients", JSON.stringify(ingredients));
  form.set("steps", JSON.stringify(steps));
  return form;
}

describe("parseRecipeFormData", () => {
  it("accepts a title-only recipe and applies defaults", () => {
    const result = parseRecipeFormData(recipeForm());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.title).toBe("עוגת תפוזים");
    expect(result.data.status).toBe("READY");
    expect(result.data.language).toBe("he");
    expect(result.data.ingredients).toEqual([]);
    expect(result.data.steps).toEqual([]);
    expect(result.data.sourceUrl).toBe("");
  });

  it("requires a title", () => {
    const result = parseRecipeFormData(recipeForm({ title: "   " }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toBe(he.validation.titleRequired);
  });

  it("drops rows the user added but never filled in", () => {
    const result = parseRecipeFormData(
      recipeForm({}, [{ name: "", quantity: "", unit: "", notes: "" }], [{ text: "  " }]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.ingredients).toEqual([]);
    expect(result.data.steps).toEqual([]);
  });

  it("keeps the original quantity wording for the service layer to parse", () => {
    const result = parseRecipeFormData(
      recipeForm({}, [{ name: "קמח", quantity: "1/2", unit: "כוס", confidence: null }]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.ingredients[0]).toMatchObject({ name: "קמח", quantity: "1/2", unit: "כוס" });
  });

  it("rejects an ingredient without a name", () => {
    const result = parseRecipeFormData(recipeForm({}, [{ name: "", quantity: "2" }]));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.some((issue) => issue.message === he.validation.ingredientNameRequired)).toBe(
      true,
    );
  });

  it("rejects non-numeric minute values", () => {
    const result = parseRecipeFormData(recipeForm({ prepTime: "רבע שעה" }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toBe(he.validation.minutesInvalid);
  });

  it("rejects unsafe or malformed source URLs", () => {
    for (const sourceUrl of ["javascript:alert(1)", "not a url", "ftp://example.com/r"]) {
      const result = parseRecipeFormData(recipeForm({ sourceUrl }));
      expect(result.ok).toBe(false);
    }

    const valid = parseRecipeFormData(recipeForm({ sourceUrl: "https://www.example.com/recipe" }));
    expect(valid.ok).toBe(true);
  });

  it("fails cleanly when the hidden JSON payload is corrupt", () => {
    const form = recipeForm();
    form.set("ingredients", "{not json");

    const result = parseRecipeFormData(form);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toBe(he.validation.genericError);
  });

  it("caps the number of ingredients and steps", () => {
    const tooManyIngredients = Array.from({ length: 101 }, () => ({ name: "מצרך" }));
    const ingredients = parseRecipeFormData(recipeForm({}, tooManyIngredients));
    expect(ingredients.ok).toBe(false);

    const tooManySteps = Array.from({ length: 101 }, () => ({ text: "שלב" }));
    const steps = parseRecipeFormData(recipeForm({}, [], tooManySteps));
    expect(steps.ok).toBe(false);
  });
});

describe("parseCookingAttemptFormData", () => {
  it("accepts an attempt with defaults", () => {
    const form = new FormData();
    form.set("outcome", "SUCCESSFUL");

    const result = parseCookingAttemptFormData(form);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.outcome).toBe("SUCCESSFUL");
    expect(result.data.rating).toBe("");
  });

  it("rejects an out-of-range rating and an impossible date", () => {
    const badRating = new FormData();
    badRating.set("outcome", "SUCCESSFUL");
    badRating.set("rating", "9");
    expect(parseCookingAttemptFormData(badRating).ok).toBe(false);

    const badDate = new FormData();
    badDate.set("outcome", "SUCCESSFUL");
    badDate.set("cookedAt", "14/03/2026");
    expect(parseCookingAttemptFormData(badDate).ok).toBe(false);
  });
});

describe("parseLibraryQuery", () => {
  it("applies defaults and falls back on junk values", () => {
    expect(parseLibraryQuery({})).toEqual({
      q: "",
      outcome: "all",
      sort: "newest",
      favorites: false,
    });
    expect(parseLibraryQuery({ outcome: "bogus", sort: "bogus" })).toEqual({
      q: "",
      outcome: "all",
      sort: "newest",
      favorites: false,
    });
    expect(parseLibraryQuery({ q: ["עוגה", "בר"], outcome: ["successful"] })).toEqual({
      q: "עוגה",
      outcome: "successful",
      sort: "newest",
      favorites: false,
    });
  });

  it("reads the favorites filter from the query string", () => {
    expect(parseLibraryQuery({ favorites: "1" }).favorites).toBe(true);
    expect(parseLibraryQuery({ favorites: "true" }).favorites).toBe(true);
    expect(parseLibraryQuery({ favorites: "0" }).favorites).toBe(false);
    expect(parseLibraryQuery({ favorites: "nonsense" }).favorites).toBe(false);
    expect(parseLibraryQuery({ favorites: ["1", "0"] }).favorites).toBe(true);
    expect(parseLibraryQuery({}).favorites).toBe(false);
  });
});

describe("isHttpUrl", () => {
  it("accepts only http(s)", () => {
    expect(isHttpUrl("https://example.com/a")).toBe(true);
    expect(isHttpUrl("http://example.com")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isHttpUrl("")).toBe(false);
  });
});
