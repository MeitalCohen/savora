import { describe, expect, it } from "vitest";

import { extractRecipeJsonLd, firstText, parseIsoDurationToMinutes } from "./jsonld";

function pageWith(...blocks: unknown[]): string {
  const scripts = blocks
    .map((block) => `<script type="application/ld+json">${JSON.stringify(block)}</script>`)
    .join("\n");
  return `<!doctype html><html lang="he"><head>${scripts}</head><body><h1>עוגה</h1></body></html>`;
}

const recipe = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "עוגת תפוזים",
  description: "עוגה בחושה",
  recipeYield: "8 servings",
  prepTime: "PT15M",
  cookTime: "PT45M",
  recipeIngredient: ["2 כוסות קמח", "1/2 כוס סוכר"],
  recipeInstructions: [{ "@type": "HowToStep", text: "מערבבים" }],
};

describe("extractRecipeJsonLd", () => {
  it("finds a plain Recipe object", () => {
    const result = extractRecipeJsonLd(pageWith(recipe));

    expect(result.recipeNodeCount).toBe(1);
    expect(result.scriptCount).toBe(1);
    expect(result.recipe?.name).toBe("עוגת תפוזים");
    expect(result.recipe?.recipeIngredient).toEqual(["2 כוסות קמח", "1/2 כוס סוכר"]);
  });

  it("finds a Recipe inside @graph next to other nodes", () => {
    const html = pageWith({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "אתר" },
        recipe,
        { "@type": "BreadcrumbList", itemListElement: [] },
      ],
    });

    expect(extractRecipeJsonLd(html).recipe?.name).toBe("עוגת תפוזים");
  });

  it("finds a Recipe nested in mainEntity", () => {
    const html = pageWith({
      "@type": "WebPage",
      mainEntity: { "@type": "Recipe", name: "מרק" },
    });

    expect(extractRecipeJsonLd(html).recipe?.name).toBe("מרק");
  });

  it("accepts an array of @type values and schema.org URLs", () => {
    const html = pageWith({
      "@type": ["NewsArticle", "Recipe"],
      name: "כתבה עם מתכון",
    });
    expect(extractRecipeJsonLd(html).recipe?.name).toBe("כתבה עם מתכון");

    const urlTyped = extractRecipeJsonLd(
      pageWith({ "@type": "https://schema.org/Recipe", name: "עם URL" }),
    );
    expect(urlTyped.recipe?.name).toBe("עם URL");
  });

  it("survives a broken script tag and still reads the valid one", () => {
    const html = `<!doctype html><html><head>
      <script type="application/ld+json">{ not json }</script>
      <script type="application/ld+json">${JSON.stringify(recipe)}</script>
    </head><body></body></html>`;

    const result = extractRecipeJsonLd(html);
    expect(result.scriptCount).toBe(2);
    expect(result.recipe?.name).toBe("עוגת תפוזים");
  });

  it("counts multiple Recipe nodes and returns the first", () => {
    const html = pageWith(recipe, { ...recipe, name: "מתכון שני" });
    const result = extractRecipeJsonLd(html);

    expect(result.recipeNodeCount).toBe(2);
    expect(result.recipe?.name).toBe("עוגת תפוזים");
  });

  it("reports nothing when there is no Recipe", () => {
    expect(extractRecipeJsonLd("<html><body>no data</body></html>")).toEqual({
      recipe: null,
      scriptCount: 0,
      recipeNodeCount: 0,
    });
    expect(
      extractRecipeJsonLd(pageWith({ "@type": "Article", name: "לא מתכון" })).recipe,
    ).toBeNull();
  });
});

describe("parseIsoDurationToMinutes", () => {
  it("converts the ISO 8601 shapes recipe sites actually use", () => {
    expect(parseIsoDurationToMinutes("PT30M")).toBe(30);
    expect(parseIsoDurationToMinutes("PT1H20M")).toBe(80);
    expect(parseIsoDurationToMinutes("P1DT2H")).toBe(1560);
    expect(parseIsoDurationToMinutes("PT2H")).toBe(120);
  });

  it("returns null for missing or non-duration values", () => {
    expect(parseIsoDurationToMinutes(undefined)).toBeNull();
    expect(parseIsoDurationToMinutes(null)).toBeNull();
    expect(parseIsoDurationToMinutes("30 minutes")).toBeNull();
    expect(parseIsoDurationToMinutes("PT0M")).toBeNull();
    expect(parseIsoDurationToMinutes({})).toBeNull();
  });
});

describe("firstText", () => {
  it("reads strings, arrays, numbers, and nested objects", () => {
    expect(firstText("hello")).toBe("hello");
    expect(firstText(["", "two"])).toBe("two");
    expect(firstText(8)).toBe("8");
    expect(firstText({ "@type": "Person", name: "דנה" })).toBe("דנה");
    expect(firstText([{ name: "" }, { name: "יוסי" }])).toBe("יוסי");
    expect(firstText(null)).toBeNull();
    expect(firstText({})).toBeNull();
  });
});
