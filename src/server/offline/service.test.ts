import { beforeEach, describe, expect, it } from "vitest";

import { createCategory, shareCategoryByEmails } from "@/server/categories/service";
import { prisma } from "@/server/db";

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

    expect(snapshot.version).toBe(1);
    expect(snapshot.user).toEqual({ id: viewer, displayName: "Viewer", username: "viewer" });
    expect(Date.parse(snapshot.generatedAt)).not.toBeNaN();
    expect(snapshot.recipes.map((recipe) => recipe.id).sort()).toEqual(
      [ownDraft, sharedRecipe].sort(),
    );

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
});
