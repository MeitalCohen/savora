import * as cheerio from "cheerio";
import type { Element } from "domhandler";

import type { JsonLdRecipe } from "./jsonld";

/**
 * Deterministic Schema.org `Recipe` extraction from HTML microdata (and simple RDFa).
 *
 * JSON-LD is still the first choice; this covers the large set of older recipe sites that mark
 * up the same Schema.org properties with `itemscope` / `itemprop` instead of a JSON script.
 * Nothing is invented: missing properties stay missing, and values are taken verbatim from the
 * declared properties.
 */

export type MicrodataExtraction = {
  recipe: JsonLdRecipe | null;
  recipeNodeCount: number;
};

export function extractRecipeMicrodata(html: string): MicrodataExtraction {
  const $ = cheerio.load(html);

  const hasType = (value: string | undefined, wanted: string): boolean => {
    if (!value) return false;
    const target = wanted.toLowerCase();
    return value.split(/\s+/).some((token) => {
      const normalized = token.trim().toLowerCase().replace(/^https?:\/\//, "");
      return (
        normalized === target ||
        normalized === `schema:${target}` ||
        normalized.endsWith(`/${target}`) ||
        normalized.endsWith(`:${target}`)
      );
    });
  };

  const propSelector = (names: string[]): string =>
    names
      .flatMap((name) => [
        `[itemprop~="${name}"]`,
        `[property~="${name}"]`,
        `[property~="schema:${name}"]`,
      ])
      .join(", ");

  const rootElements = $("[itemtype], [typeof]")
    .filter(
      (_index, element) =>
        hasType($(element).attr("itemtype"), "recipe") ||
        hasType($(element).attr("typeof"), "recipe"),
    )
    .toArray();

  if (rootElements.length === 0) return { recipe: null, recipeNodeCount: 0 };

  const isOwnProperty = (root: Element, element: Element): boolean => {
    let parent = $(element).parent();
    while (parent.length > 0) {
      if (parent[0] === root) return true;
      // A nested itemscope/typeof belongs to another item (author, HowToStep, related recipe).
      if (parent.attr("itemscope") !== undefined || parent.attr("typeof") !== undefined) {
        return false;
      }
      parent = parent.parent();
    }
    return false;
  };

  const ownNodes = (root: Element, names: string[]): Element[] =>
    $(root)
      .find(propSelector(names))
      .toArray()
      .filter((element) => isOwnProperty(root, element));

  const valueOf = (element: Element): string => {
    const $element = $(element);
    const attribute = $element.attr("content") ?? $element.attr("datetime");
    if (attribute !== undefined && attribute.trim() !== "") {
      return attribute.replace(/\s+/g, " ").trim();
    }
    return $element.text().replace(/\s+/g, " ").trim();
  };

  const ownValues = (root: Element, names: string[]): string[] =>
    ownNodes(root, names)
      .map(valueOf)
      .filter((value) => value !== "");

  const firstValue = (root: Element, names: string[]): string | undefined =>
    ownValues(root, names)[0];

  const textWithBreaks = (element: Element): string => {
    const clone = $(element).clone();
    clone.find("br").replaceWith("\n");
    return clone.text().replace(/\r/g, "");
  };

  const collectSteps = (root: Element, node: Element): string[] => {
    const $node = $(node);

    // HowToStep items expose their text through itemprop="text".
    const textNodes = $node.find(propSelector(["text"])).toArray();
    if (textNodes.length > 0) {
      return textNodes.map(valueOf).filter((value) => value !== "");
    }

    // A plain <ol>/<ul>, or list items inside the instruction block.
    const listItems = $node.is("ol, ul")
      ? $node.children("li").toArray()
      : $node
          .find("li")
          .toArray()
          .filter((element) => $(element).parentsUntil($node).filter("li").length === 0);
    if (listItems.length > 0) {
      return listItems.map((element) => valueOf(element)).filter((value) => value !== "");
    }

    // A HowToSection wrapping HowToStep/recipeInstructions children.
    const nestedInstructions = $node.find(propSelector(["recipeInstructions"])).toArray();
    if (nestedInstructions.length > 0) {
      return nestedInstructions.map(valueOf).filter((value) => value !== "");
    }

    // Paragraphs inside the block are separate steps.
    const paragraphs = $node.children("p").toArray();
    if (paragraphs.length > 1) {
      return paragraphs.map(valueOf).filter((value) => value !== "");
    }

    return textWithBreaks(node)
      .split(/\n+/)
      .map((part) => part.replace(/\s+/g, " ").trim())
      .filter((part) => part !== "");
  };

  const sectionNameFor = (root: Element, element: Element): string | undefined => {
    let current = $(element);
    while (current.length > 0) {
      if (
        hasType(current.attr("itemtype"), "HowToSection") ||
        hasType(current.attr("typeof"), "HowToSection")
      ) {
        const name = ownNodes(current[0] as Element, ["name"])
          .map(valueOf)
          .find((value) => value !== "");
        if (name) return name;
      }
      if (current[0] === root) break;
      current = current.parent();
    }
    return undefined;
  };

  const extractInstructions = (root: Element): unknown[] => {
    const nodes = ownNodes(root, ["recipeInstructions"]).filter((element) => {
      let parent = $(element).parent();
      while (parent.length > 0 && parent[0] !== root) {
        const property = `${parent.attr("itemprop") ?? ""} ${parent.attr("property") ?? ""}`;
        if (property.includes("recipeInstructions")) return false;
        parent = parent.parent();
      }
      return true;
    });

    const instructions: unknown[] = [];
    for (const node of nodes) {
      const steps = collectSteps(root, node);
      if (steps.length === 0) continue;

      const sectionName = sectionNameFor(root, node);
      if (sectionName) {
        instructions.push({
          "@type": "HowToSection",
          name: sectionName,
          itemListElement: steps.map((text) => ({ "@type": "HowToStep", text })),
        });
      } else {
        instructions.push(...steps);
      }
    }
    return instructions;
  };

  const extractAuthor = (root: Element): string | undefined => {
    for (const author of ownNodes(root, ["author"])) {
      const name = ownNodes(author, ["name"])
        .map(valueOf)
        .find((value) => value !== "");
      if (name) return name;
      const text = valueOf(author);
      if (text) return text;
    }
    return undefined;
  };

  const scored = rootElements
    .map((element) => ({
      element,
      score: $(element).find("[itemprop], [property]").length,
    }))
    .sort((a, b) => b.score - a.score);
  const root = scored[0].element;

  const recipe: JsonLdRecipe = {};
  const set = <K extends keyof JsonLdRecipe>(key: K, value: JsonLdRecipe[K] | undefined): void => {
    if (value !== undefined && value !== "") recipe[key] = value;
  };

  set("name", firstValue(root, ["name"]));
  set("description", firstValue(root, ["description"]));
  set("recipeYield", firstValue(root, ["recipeYield"]));
  set("prepTime", firstValue(root, ["prepTime"]));
  set("cookTime", firstValue(root, ["cookTime"]));
  set("totalTime", firstValue(root, ["totalTime"]));
  set("inLanguage", firstValue(root, ["inLanguage"]));
  set("author", extractAuthor(root));

  const ingredients = ownValues(root, ["recipeIngredient", "ingredients"]);
  if (ingredients.length > 0) recipe.recipeIngredient = ingredients;

  const instructions = extractInstructions(root);
  if (instructions.length > 0) recipe.recipeInstructions = instructions;

  return {
    recipe: Object.keys(recipe).length > 0 ? recipe : null,
    recipeNodeCount: rootElements.length,
  };
}
