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

describe("parseRecipeFormData images", () => {
  it("accepts an empty picture and a base64 image data URL", () => {
    const withoutImage = parseRecipeFormData(recipeForm());
    expect(withoutImage.ok).toBe(true);
    if (!withoutImage.ok) return;
    expect(withoutImage.data.imageData).toBe("");
    expect(withoutImage.data.removeImage).toBe(false);

    const withImage = parseRecipeFormData(
      recipeForm({ imageData: "data:image/jpeg;base64,AAAA" }),
    );
    expect(withImage.ok).toBe(true);
    if (!withImage.ok) return;
    expect(withImage.data.imageData).toBe("data:image/jpeg;base64,AAAA");
  });

  it("reads the remove-picture flag", () => {
    const result = parseRecipeFormData(recipeForm({ removeImage: "1" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.removeImage).toBe(true);
  });

  it("rejects image payloads that are not base64 image data URLs", () => {
    for (const imageData of [
      "https://example.com/picture.jpg",
      "data:text/plain;base64,AAAA",
      "data:image/jpeg,not-base64",
    ]) {
      const result = parseRecipeFormData(recipeForm({ imageData }));
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.message).toBe(he.validation.imageInvalid);
    }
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

describe("parseRecipeFormData categories", () => {
  it("keeps an existing category id", () => {
    const result = parseRecipeFormData(recipeForm({ categoryId: "cat-1" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.categoryId).toBe("cat-1");
    expect(result.data.newCategoryName).toBe("");
  });

  it("treats the new-category option as a name, not an id", () => {
    const result = parseRecipeFormData(
      recipeForm({ categoryId: "__new__", newCategoryName: "  עוגות  " }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.categoryId).toBe("");
    expect(result.data.newCategoryName).toBe("עוגות");
  });

  it("requires a name when the new-category option is chosen", () => {
    const result = parseRecipeFormData(
      recipeForm({ categoryId: "__new__", newCategoryName: "   " }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toBe(he.categories.nameRequired);
  });

  it("leaves the category empty when the field is omitted", () => {
    const result = parseRecipeFormData(recipeForm());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.categoryId).toBe("");
    expect(result.data.newCategoryName).toBe("");
  });
});

describe("parseLibraryQuery", () => {
  it("applies defaults and falls back on junk values", () => {
    expect(parseLibraryQuery({})).toEqual({
      q: "",
      outcome: "all",
      sort: "newest",
      favorites: false,
      category: "all",
      page: 1,
      pageSize: 24,
    });
    expect(parseLibraryQuery({ outcome: "bogus", sort: "bogus" })).toEqual({
      q: "",
      outcome: "all",
      sort: "newest",
      favorites: false,
      category: "all",
      page: 1,
      pageSize: 24,
    });
    expect(parseLibraryQuery({ q: ["עוגה", "בר"], outcome: ["successful"] })).toEqual({
      q: "עוגה",
      outcome: "successful",
      sort: "newest",
      favorites: false,
      category: "all",
      page: 1,
      pageSize: 24,
    });
  });

  it("reads the page and page size from the query string", () => {
    expect(parseLibraryQuery({ page: "3", pageSize: "42" })).toMatchObject({
      page: 3,
      pageSize: 42,
    });
    expect(parseLibraryQuery({ pageSize: "12" }).pageSize).toBe(12);
    expect(parseLibraryQuery({ pageSize: "60" }).pageSize).toBe(60);
    expect(parseLibraryQuery({ page: "0" }).page).toBe(1);
    expect(parseLibraryQuery({ page: "-2" }).page).toBe(1);
    expect(parseLibraryQuery({ page: "abc" }).page).toBe(1);
    expect(parseLibraryQuery({ pageSize: "999" }).pageSize).toBe(24);
    expect(parseLibraryQuery({ pageSize: "abc" }).pageSize).toBe(24);
    expect(parseLibraryQuery({ page: ["2", "3"], pageSize: ["42", "12"] })).toMatchObject({
      page: 2,
      pageSize: 42,
    });
  });

  it("reads the category filter from the query string", () => {
    expect(parseLibraryQuery({}).category).toBe("all");
    expect(parseLibraryQuery({ category: "none" }).category).toBe("none");
    expect(parseLibraryQuery({ category: "cat-1" }).category).toBe("cat-1");
    expect(parseLibraryQuery({ category: "   " }).category).toBe("all");
    expect(parseLibraryQuery({ category: ["cat-2", "cat-3"] }).category).toBe("cat-2");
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
