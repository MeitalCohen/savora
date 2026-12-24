import { describe, expect, it } from "vitest";

import { recipeSourceTag } from "./recipe-source-tag";

describe("recipeSourceTag", () => {
  it("shows the domain for an imported recipe", () => {
    const tag = recipeSourceTag({
      sourceUrl: "https://www.facebook.com/reel/123",
      sourcePlatform: "facebook.com",
    });

    expect(tag).toMatchObject({ kind: "domain", label: "facebook.com", dir: "ltr" });
    expect(tag.colorClass).toContain("blue");
  });

  it("derives the domain from the URL when no platform is stored", () => {
    const tag = recipeSourceTag({ sourceUrl: "https://www.example.org/recipe/1" });
    expect(tag).toMatchObject({ kind: "domain", label: "example.org" });
  });

  it("uses the same color for the same unknown domain", () => {
    const first = recipeSourceTag({ sourceUrl: "https://recipes.example.org/a" });
    const second = recipeSourceTag({ sourceUrl: "https://recipes.example.org/b" });
    expect(first.colorClass).toBe(second.colorClass);
  });

  it("uses a distinct handwritten tag when the recipe has no source", () => {
    const tag = recipeSourceTag({ sourceUrl: null, sourcePlatform: null });
    expect(tag.kind).toBe("manual");
    expect(tag.label).toBe("כתב יד");
    expect(tag.colorClass).toContain("border-dashed");
  });

  it("treats a manual platform without a usable URL as handwritten", () => {
    const tag = recipeSourceTag({ sourceUrl: null, sourcePlatform: "manual" });
    expect(tag.kind).toBe("manual");
  });
});
