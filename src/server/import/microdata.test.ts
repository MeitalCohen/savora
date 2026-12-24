import { describe, expect, it } from "vitest";

import { extractRecipeMicrodata } from "./microdata";

describe("extractRecipeMicrodata", () => {
  it("reads the common Schema.org Recipe properties and keeps the author name out of the recipe name", () => {
    const html = `<!doctype html><html><body>
      <div itemscope itemtype="https://schema.org/Recipe">
        <h1 itemprop="name">עוגת תפוזים</h1>
        <p itemprop="description">עוגה בחושה וקלה</p>
        <meta itemprop="prepTime" content="PT15M" />
        <span itemprop="cookTime">PT45M</span>
        <span itemprop="totalTime">PT60M</span>
        <span itemprop="recipeYield">8 מנות</span>
        <meta itemprop="inLanguage" content="he" />
        <div itemprop="author" itemscope itemtype="https://schema.org/Person">
          <span itemprop="name">דנה</span>
        </div>
        <ul>
          <li itemprop="recipeIngredient">2 כוסות קמח</li>
          <li itemprop="recipeIngredient">1/2 כוס סוכר</li>
        </ul>
        <div itemprop="recipeInstructions">
          <ol>
            <li>מערבבים את המצרכים.</li>
            <li>אופים 45 דקות.</li>
          </ol>
        </div>
      </div>
    </body></html>`;

    const result = extractRecipeMicrodata(html);

    expect(result.recipeNodeCount).toBe(1);
    expect(result.recipe).toMatchObject({
      name: "עוגת תפוזים",
      description: "עוגה בחושה וקלה",
      prepTime: "PT15M",
      cookTime: "PT45M",
      totalTime: "PT60M",
      recipeYield: "8 מנות",
      inLanguage: "he",
      author: "דנה",
      recipeIngredient: ["2 כוסות קמח", "1/2 כוס סוכר"],
      recipeInstructions: ["מערבבים את המצרכים.", "אופים 45 דקות."],
    });
  });

  it("preserves HowToSection names and HowToStep text", () => {
    const html = `<div itemscope itemtype="http://schema.org/Recipe">
      <span itemprop="name">מרק ירקות</span>
      <div itemprop="recipeInstructions" itemscope itemtype="http://schema.org/HowToSection">
        <span itemprop="name">למרק</span>
        <div itemprop="itemListElement" itemscope itemtype="http://schema.org/HowToStep">
          <span itemprop="text">מרתיחים מים</span>
        </div>
        <div itemprop="itemListElement" itemscope itemtype="http://schema.org/HowToStep">
          <span itemprop="text">מוסיפים ירקות</span>
        </div>
      </div>
    </div>`;

    const recipe = extractRecipeMicrodata(html).recipe;

    expect(recipe?.recipeInstructions).toEqual([
      {
        "@type": "HowToSection",
        name: "למרק",
        itemListElement: [
          { "@type": "HowToStep", text: "מרתיחים מים" },
          { "@type": "HowToStep", text: "מוסיפים ירקות" },
        ],
      },
    ]);
  });

  it("supports RDFa property attributes as well as microdata", () => {
    const html = `<div vocab="https://schema.org/" typeof="Recipe">
      <span property="name">עוגיות</span>
      <span property="recipeIngredient">1 ביצה</span>
      <span property="recipeIngredient">1 כוס קמח</span>
      <div property="recipeInstructions">
        <span property="text">לערבב ולאפות</span>
      </div>
    </div>`;

    const recipe = extractRecipeMicrodata(html).recipe;

    expect(recipe).toMatchObject({
      name: "עוגיות",
      recipeIngredient: ["1 ביצה", "1 כוס קמח"],
      recipeInstructions: ["לערבב ולאפות"],
    });
  });

  it("prefers the richer recipe when a page contains several recipe scopes", () => {
    const html = `<html><body>
      <div itemscope itemtype="https://schema.org/Recipe">
        <span itemprop="name">מתכון מקוצר</span>
      </div>
      <div itemscope itemtype="https://schema.org/Recipe">
        <span itemprop="name">מתכון מלא</span>
        <span itemprop="recipeIngredient">2 כוסות קמח</span>
        <span itemprop="recipeIngredient">1 ביצה</span>
        <span itemprop="recipeInstructions">לערבב ולאפות</span>
      </div>
    </body></html>`;

    const result = extractRecipeMicrodata(html);

    expect(result.recipeNodeCount).toBe(2);
    expect(result.recipe?.name).toBe("מתכון מלא");
  });

  it("ignores nested itemscopes that are not the recipe itself", () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe">
      <span itemprop="name">עוגה</span>
      <div itemprop="author" itemscope itemtype="https://schema.org/Person">
        <span itemprop="name">שף אחר</span>
      </div>
    </div>`;

    expect(extractRecipeMicrodata(html).recipe).toMatchObject({
      name: "עוגה",
      author: "שף אחר",
    });
  });

  it("returns null when the page has no Recipe scope", () => {
    const result = extractRecipeMicrodata(
      `<div itemscope itemtype="https://schema.org/Article"><span itemprop="name">מאמר</span></div>`,
    );
    expect(result).toEqual({ recipe: null, recipeNodeCount: 0 });
  });
});
