import { beforeEach, describe, expect, it } from "vitest";

import { createCategory, shareCategoryByEmails } from "@/server/categories/service";
import { prisma } from "@/server/db";
import { addCookingAttempt } from "@/server/recipes/service";

import { buildOfflineSnapshot } from "./service";

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@example.com`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

async function createRecipe(
  ownerId: string,
  title: string,
  options: {
    status?: "DRAFT" | "NEEDS_REVIEW" | "READY" | "ARCHIVED";
    categoryId?: string | null;
    deletedAt?: Date | null;
    ingredients?: string[];
    steps?: string[];
  } = {},
): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: options.status ?? "READY",
      categoryId: options.categoryId ?? null,
      deletedAt: options.deletedAt ?? null,
      ingredients: {
        create: (options.ingredients ?? ["קמח"]).map((name, position) => ({
          position,
          name,
        })),
      },
      steps: {
        create: (options.steps ?? ["לערבב ולאפות"]).map((text, position) => ({
          position,
          text,
        })),
      },
    },
    select: { id: true },
  });
  return recipe.id;
}

beforeEach(async () => {
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
});

describe("buildOfflineSnapshot", () => {
  it("includes own live recipes plus shared-folder recipes, never private or trashed ones", async () => {
    const viewer = await createUser("viewer");
    const other = await createUser("other");
    const ownFolder = await createCategory(viewer, "שלי");
    const sharedFolder = await createCategory(other, "משותפת");
    const share = await shareCategoryByEmails(
      other,
      sharedFolder.id,
      ["viewer@example.com"],
      true,
    );
    expect(share.ok).toBe(true);

    const ownDraft = await createRecipe(viewer, "עוגה", {
      categoryId: ownFolder.id,
      status: "DRAFT",
      ingredients: ["קמח", "שוקולד"],
      steps: ["לערבב", "לאפות"],
    });
    const sharedRecipe = await createRecipe(other, "מרק", {
      categoryId: sharedFolder.id,
    });
    await createRecipe(other, "סודי", { categoryId: null });
    await createRecipe(viewer, "בארכיון", { status: "ARCHIVED" });
    await createRecipe(viewer, "בסל", { deletedAt: new Date() });

    const snapshot = await buildOfflineSnapshot({
      id: viewer,
      displayName: "Viewer",
      username: "viewer",
    });

    expect(snapshot.version).toBe(2);
    expect(snapshot.full).toBe(true);
    expect(snapshot.user).toEqual({ id: viewer, displayName: "Viewer", username: "viewer" });
    expect(Date.parse(snapshot.generatedAt)).not.toBeNaN();
    expect(snapshot.recipes.map((recipe) => recipe.id).sort()).toEqual(
      [ownDraft, sharedRecipe].sort(),
    );
    for (const recipe of snapshot.recipes) {
      expect(typeof recipe.version).toBe("string");
      expect(recipe.version.length).toBeGreaterThan(0);
    }

    const own = snapshot.recipes.find((recipe) => recipe.id === ownDraft);
    expect(own?.category).toEqual({ id: ownFolder.id, name: "שלי" });
    expect(own?.ingredients.map((ingredient) => ingredient.name)).toEqual(["קמח", "שוקולד"]);
    expect(own?.steps.map((step) => step.text)).toEqual(["לערבב", "לאפות"]);
    expect(own?.ingredientCount).toBe(2);

    const folderIds = snapshot.categories.map((category) => category.id);
    expect(folderIds).toContain(ownFolder.id);
    expect(folderIds).toContain(sharedFolder.id);
    const sharedOption = snapshot.categories.find((category) => category.id === sharedFolder.id);
    expect(sharedOption?.isShared).toBe(true);
    expect(sharedOption?.sharedBy).toBe("other");
  });

  it("sends only changed recipes and reports removed ones on incremental sync", async () => {
    const viewer = await createUser("viewer");
    const user = { id: viewer, displayName: "Viewer", username: "viewer" };
    const cake = await createRecipe(viewer, "עוגה");
    const soup = await createRecipe(viewer, "מרק");

    const full = await buildOfflineSnapshot(user);
    const knownVersions = Object.fromEntries(
      full.recipes.map((recipe) => [recipe.id, recipe.version]),
    );

    // Nothing changed: no recipes are resent and nothing is removed.
    const unchanged = await buildOfflineSnapshot(user, {
      userId: viewer,
      versions: knownVersions,
      incremental: true,
    });
    expect(unchanged.full).toBe(false);
    expect(unchanged.recipes).toEqual([]);
    expect(unchanged.removedRecipeIds).toEqual([]);

    // Editing one recipe bumps only that recipe's version.
    await prisma.recipe.update({ where: { id: cake }, data: { title: "עוגה חדשה" } });
    const afterEdit = await buildOfflineSnapshot(user, {
      userId: viewer,
      versions: knownVersions,
      incremental: true,
    });
    expect(afterEdit.recipes.map((recipe) => recipe.id)).toEqual([cake]);
    expect(afterEdit.recipes[0].title).toBe("עוגה חדשה");
    expect(afterEdit.recipes[0].version).not.toBe(knownVersions[cake]);

    // A cooking attempt changes the payload even though the recipe row's updatedAt may not.
    await addCookingAttempt(
      viewer,
      soup,
      { outcome: "SUCCESSFUL", rating: "", cookedAt: "", notes: "", changesMade: "" },
      new Date(),
    );
    const afterAttempt = await buildOfflineSnapshot(user, {
      userId: viewer,
      versions: { ...knownVersions, [cake]: afterEdit.recipes[0].version },
      incremental: true,
    });
    expect(afterAttempt.recipes.map((recipe) => recipe.id)).toEqual([soup]);

    // A recipe that is no longer in the live library is reported for removal.
    await prisma.recipe.update({ where: { id: soup }, data: { deletedAt: new Date() } });
    const afterTrash = await buildOfflineSnapshot(user, {
      userId: viewer,
      versions: { ...knownVersions, [cake]: afterEdit.recipes[0].version },
      incremental: true,
    });
    expect(afterTrash.removedRecipeIds).toEqual([soup]);
  });

  it("falls back to a full snapshot when the device copy belongs to another user", async () => {
    const viewer = await createUser("viewer");
    const other = await createUser("other");
    const recipe = await createRecipe(viewer, "עוגה");

    const snapshot = await buildOfflineSnapshot(
      { id: viewer, displayName: "Viewer", username: "viewer" },
      { userId: other, versions: { [recipe]: "old-version" }, incremental: true },
    );

    expect(snapshot.full).toBe(true);
    expect(snapshot.recipes.map((item) => item.id)).toEqual([recipe]);
    expect(snapshot.removedRecipeIds).toEqual([]);
  });
});
