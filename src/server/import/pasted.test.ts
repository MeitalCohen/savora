import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";
import { he } from "@/lib/i18n/he";

import { importPastedRecipe } from "./pasted";
import { HEBREW_CAPTION, UNSTRUCTURED_CAPTION } from "./test-fixtures";

const REEL = "https://www.facebook.com/reel/2235307077343513";

async function resetDatabase(): Promise<void> {
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { username: "meital", email: "meital@example.com", displayName: "Meital", passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("importPastedRecipe", () => {
  it("turns a pasted comment into a draft with a COMMENT source", async () => {
    const ownerId = await createUser();

    const result = await importPastedRecipe({ ownerId, text: HEBREW_CAPTION, sourceUrl: REEL });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: result.recipeId },
      include: { ingredients: true, steps: true, sources: true },
    });

    expect(recipe.status).toBe("NEEDS_REVIEW");
    expect(recipe.language).toBe("he");
    expect(recipe.title).toBe("מתכון ללחמניות בשר הכי יפות וטעימות בעולם");
    expect(recipe.ingredients).toHaveLength(15);
    expect(recipe.steps).toHaveLength(2);

    // It came from a comment on the post, not from a recipe webpage.
    expect(recipe.sources).toHaveLength(1);
    expect(recipe.sources[0]).toMatchObject({
      platform: "facebook.com",
      sourceType: "COMMENT",
      sourceUrl: REEL,
      accessStatus: "SUCCESS",
    });

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("PASTED_COMMENT");
    expect(String(extraction.textExcerpt)).toContain("מצרכים ללחמניות");
  });

  it("works without a URL, leaving no source row", async () => {
    const ownerId = await createUser();

    const result = await importPastedRecipe({ ownerId, text: HEBREW_CAPTION });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: result.recipeId },
      include: { sources: true, ingredients: true },
    });

    expect(recipe.sources).toEqual([]);
    expect(recipe.ingredients).toHaveLength(15);
  });

  it("keeps unparsable text verbatim in the notes instead of inventing a recipe", async () => {
    const ownerId = await createUser();

    const result = await importPastedRecipe({ ownerId, text: UNSTRUCTURED_CAPTION });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: result.recipeId },
      include: { ingredients: true, steps: true },
    });

    expect(recipe.ingredients).toEqual([]);
    expect(recipe.steps).toEqual([]);
    expect(recipe.notes).toContain("משהו מטורף");
    expect(recipe.status).toBe("NEEDS_REVIEW");

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.warnings).toEqual(["no_sections_detected"]);
  });

  it("rejects text that is too short and creates nothing", async () => {
    const ownerId = await createUser();

    const result = await importPastedRecipe({ ownerId, text: "קצר מדי" });
    expect(result).toEqual({ ok: false, message: he.import.pasteTooShort });
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("rejects an invalid source URL without creating a recipe", async () => {
    const ownerId = await createUser();

    const result = await importPastedRecipe({
      ownerId,
      text: HEBREW_CAPTION,
      sourceUrl: "http://127.0.0.1/admin",
    });

    expect(result).toEqual({ ok: false, message: he.validation.sourceUrlInvalid });
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("does not require the text to be Hebrew", async () => {
    const ownerId = await createUser();

    const result = await importPastedRecipe({
      ownerId,
      text: "Ingredients:\n2 cups flour\n1 egg\n\nInstructions:\n1. Mix.\n2. Bake.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: result.recipeId },
      include: { ingredients: true, steps: true },
    });

    expect(recipe.language).toBe("en");
    expect(recipe.ingredients).toHaveLength(2);
    expect(recipe.steps).toHaveLength(2);
  });
});
