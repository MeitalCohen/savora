import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import {
  assignRecipesToCategory,
  createCategory,
  deleteCategory,
  deleteCategoryWithOptions,
  findOrCreateCategoryId,
  listCategories,
  listCategoryOptions,
  listCategorySharesForOwner,
  listSharedCategories,
  moveCategory,
  removeCategoryShare,
  renameCategory,
  shareCategoryByEmails,
  sharedCategoryIdsForUser,
} from "./service";

async function resetDatabase(): Promise<void> {
  await prisma.recipe.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@test.invalid`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("categories service", () => {
  it("creates a category and normalizes its display name", async () => {
    const ownerId = await createUser("meital");

    const category = await createCategory(ownerId, "  עוגות   גבינה  ");

    expect(category.name).toBe("עוגות גבינה");
    expect(await listCategories(ownerId)).toMatchObject([
      { id: category.id, name: "עוגות גבינה", recipeCount: 0 },
    ]);
  });

  it("rejects a duplicate name regardless of case/whitespace", async () => {
    const ownerId = await createUser("meital");
    await createCategory(ownerId, "Cakes");

    await expect(createCategory(ownerId, "  cakes  ")).rejects.toThrow("CATEGORY_NAME_TAKEN");
  });

  it("allows two owners to use the same category name", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");

    await createCategory(ownerId, "עוגות");
    await expect(createCategory(strangerId, "עוגות")).resolves.toMatchObject({ name: "עוגות" });
  });

  it("finds an existing category by name or creates a new one", async () => {
    const ownerId = await createUser("meital");

    const first = await findOrCreateCategoryId(ownerId, "מרקים");
    const again = await findOrCreateCategoryId(ownerId, "  מרקים ");
    const other = await findOrCreateCategoryId(ownerId, "סלטים");

    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(await prisma.recipeCategory.count({ where: { ownerId } })).toBe(2);
  });

  it("counts only live library recipes in a category", async () => {
    const ownerId = await createUser("meital");
    const category = await createCategory(ownerId, "עוגות");

    await prisma.recipe.create({ data: { ownerId, title: "פעיל", categoryId: category.id } });
    await prisma.recipe.create({
      data: { ownerId, title: "בארכיון", categoryId: category.id, status: "ARCHIVED" },
    });
    await prisma.recipe.create({
      data: { ownerId, title: "בסל", categoryId: category.id, deletedAt: new Date() },
    });

    const [result] = await listCategories(ownerId);
    expect(result.recipeCount).toBe(1);
  });

  it("renames a category and rejects a name already used by another", async () => {
    const ownerId = await createUser("meital");
    const cakes = await createCategory(ownerId, "עוגות");
    await createCategory(ownerId, "מרקים");

    await expect(renameCategory(ownerId, cakes.id, "קינוחים")).resolves.toMatchObject({
      name: "קינוחים",
    });
    await expect(renameCategory(ownerId, cakes.id, "מרקים")).rejects.toThrow("CATEGORY_NAME_TAKEN");
    // Renaming to the same name (different case/whitespace) is allowed.
    await expect(renameCategory(ownerId, cakes.id, "  קינוחים ")).resolves.toMatchObject({
      name: "קינוחים",
    });
  });

  it("does not rename or delete another owner's category", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const category = await createCategory(ownerId, "שלהם");

    await expect(renameCategory(strangerId, category.id, "שלי")).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );
    expect(await deleteCategory(strangerId, category.id)).toBeNull();
    expect(await prisma.recipeCategory.findUnique({ where: { id: category.id } })).not.toBeNull();
  });

  it("deleting a category keeps its recipes and unfiles them", async () => {
    const ownerId = await createUser("meital");
    const category = await createCategory(ownerId, "זמני");
    const recipe = await prisma.recipe.create({
      data: { ownerId, title: "נשאר", categoryId: category.id },
      select: { id: true },
    });

    expect(await deleteCategory(ownerId, category.id)).toBe("זמני");

    const kept = await prisma.recipe.findUnique({ where: { id: recipe.id } });
    expect(kept).not.toBeNull();
    expect(kept?.categoryId).toBeNull();
    expect(await listCategories(ownerId)).toEqual([]);
  });

  it("bulk-files owned recipes into a folder and ignores foreign recipes", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const category = await createCategory(ownerId, "עוגות");
    const cake = await prisma.recipe.create({
      data: { ownerId, title: "עוגה" },
      select: { id: true },
    });
    const cookie = await prisma.recipe.create({
      data: { ownerId, title: "עוגיות" },
      select: { id: true },
    });
    const foreign = await prisma.recipe.create({
      data: { ownerId: strangerId, title: "שלהם" },
      select: { id: true },
    });

    const moved = await assignRecipesToCategory(ownerId, [cake.id, cookie.id, foreign.id], category.id);

    expect(moved).toBe(2);
    expect(
      (await prisma.recipe.findMany({ where: { ownerId }, select: { categoryId: true } })).map(
        (recipe) => recipe.categoryId,
      ),
    ).toEqual([category.id, category.id]);
    expect(
      (await prisma.recipe.findUnique({ where: { id: foreign.id } }))?.categoryId,
    ).toBeNull();
  });

  it("unfiles recipes when given no folder", async () => {
    const ownerId = await createUser("meital");
    const category = await createCategory(ownerId, "זמני");
    const recipe = await prisma.recipe.create({
      data: { ownerId, title: "נשאר", categoryId: category.id },
      select: { id: true },
    });

    expect(await assignRecipesToCategory(ownerId, [recipe.id], null)).toBe(1);
    expect(
      (await prisma.recipe.findUnique({ where: { id: recipe.id } }))?.categoryId,
    ).toBeNull();
  });

  it("refuses to move recipes into another owner's folder", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const foreignCategory = await createCategory(strangerId, "שלהם");
    const recipe = await prisma.recipe.create({
      data: { ownerId, title: "שלי" },
      select: { id: true },
    });

    await expect(
      assignRecipesToCategory(ownerId, [recipe.id], foreignCategory.id),
    ).rejects.toThrow("CATEGORY_NOT_FOUND");
    expect(
      (await prisma.recipe.findUnique({ where: { id: recipe.id } }))?.categoryId,
    ).toBeNull();
  });

  it("creates nested subfolders and keeps folder names unique per owner", async () => {
    const ownerId = await createUser("meital");
    const parentA = await createCategory(ownerId, "עוגות");
    const parentB = await createCategory(ownerId, "מאפים");

    const childA = await createCategory(ownerId, "קרמבו", parentA.id);
    expect(childA).toMatchObject({ name: "קרמבו", parentId: parentA.id });

    // The same name is refused under another parent and at the top level.
    await expect(createCategory(ownerId, "קרמבו", parentB.id)).rejects.toThrow(
      "CATEGORY_NAME_TAKEN",
    );
    await expect(createCategory(ownerId, "  קרמבו  ")).rejects.toThrow("CATEGORY_NAME_TAKEN");
    // Renaming another folder to an existing name is refused too.
    await expect(renameCategory(ownerId, parentB.id, "קרמבו")).rejects.toThrow(
      "CATEGORY_NAME_TAKEN",
    );

    await expect(createCategory(ownerId, "מתחת לקרמבו", childA.id)).resolves.toMatchObject({
      parentId: childA.id,
    });
    // find-or-create reuses the existing globally-named folder instead of duplicating it.
    await expect(findOrCreateCategoryId(ownerId, "קרמבו", parentB.id)).resolves.toBe(childA.id);
  });

  it("moves a folder (with its subtree) and refuses cycles or foreign targets", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const parentA = await createCategory(ownerId, "עוגות");
    const parentB = await createCategory(ownerId, "מאפים");
    const child = await createCategory(ownerId, "קרמבו", parentA.id);
    const grandchild = await createCategory(ownerId, "שוקולד", child.id);
    const foreign = await createCategory(strangerId, "שלהם");

    // A folder cannot move under itself or one of its descendants.
    await expect(moveCategory(ownerId, parentA.id, parentA.id)).rejects.toThrow(
      "CATEGORY_MOVE_INVALID",
    );
    await expect(moveCategory(ownerId, parentA.id, grandchild.id)).rejects.toThrow(
      "CATEGORY_MOVE_INVALID",
    );

    // Foreign or unknown folders/targets are refused.
    await expect(moveCategory(ownerId, foreign.id, parentB.id)).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );
    await expect(moveCategory(ownerId, parentA.id, foreign.id)).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );
    await expect(moveCategory(ownerId, parentA.id, "missing")).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );

    await expect(moveCategory(ownerId, child.id, parentB.id)).resolves.toMatchObject({
      id: child.id,
      parentId: parentB.id,
    });
    // The whole subtree travels with the folder.
    await expect(
      prisma.recipeCategory.findUnique({ where: { id: grandchild.id } }),
    ).resolves.toMatchObject({ parentId: child.id });

    // Moving to the top level clears the parent.
    await expect(moveCategory(ownerId, child.id, null)).resolves.toMatchObject({
      parentId: null,
    });
  });

  it("rejects a foreign or unknown parent folder", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const foreign = await createCategory(strangerId, "שלהם");

    await expect(createCategory(ownerId, "שלי", foreign.id)).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );
    await expect(createCategory(ownerId, "שלי", "missing")).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );
    await expect(findOrCreateCategoryId(ownerId, "שלי", foreign.id)).rejects.toThrow(
      "CATEGORY_NOT_FOUND",
    );
  });

  it("reports subtree recipe and subfolder counts", async () => {
    const ownerId = await createUser("meital");
    const root = await createCategory(ownerId, "שורש");
    const mid = await createCategory(ownerId, "אמצע", root.id);
    const leaf = await createCategory(ownerId, "עלה", mid.id);

    await prisma.recipe.create({ data: { ownerId, title: "א", categoryId: root.id } });
    await prisma.recipe.create({ data: { ownerId, title: "ב", categoryId: mid.id } });
    await prisma.recipe.create({ data: { ownerId, title: "ג", categoryId: leaf.id } });

    const list = await listCategories(ownerId);
    expect(list.find((category) => category.id === root.id)).toMatchObject({
      parentId: null,
      recipeCount: 1,
      subtreeRecipeCount: 3,
      subfolderCount: 2,
    });
    expect(list.find((category) => category.id === mid.id)).toMatchObject({
      parentId: root.id,
      recipeCount: 1,
      subtreeRecipeCount: 2,
      subfolderCount: 1,
    });
  });

  it("deletes a folder subtree and moves all its recipes into a chosen folder", async () => {
    const ownerId = await createUser("meital");
    const root = await createCategory(ownerId, "אב");
    const child = await createCategory(ownerId, "בן", root.id);
    const target = await createCategory(ownerId, "יעד");

    const inRoot = await prisma.recipe.create({
      data: { ownerId, title: "א", categoryId: root.id },
      select: { id: true },
    });
    const inChild = await prisma.recipe.create({
      data: { ownerId, title: "ב", categoryId: child.id },
      select: { id: true },
    });
    const trashedInChild = await prisma.recipe.create({
      data: { ownerId, title: "ג", categoryId: child.id, deletedAt: new Date() },
      select: { id: true },
    });

    const result = await deleteCategoryWithOptions(ownerId, root.id, {
      mode: "move",
      targetCategoryId: target.id,
    });

    expect(result).toMatchObject({
      name: "אב",
      deletedFolderCount: 2,
      movedRecipes: 3,
      movedTo: { id: target.id, name: "יעד", parentId: null },
    });
    expect(await prisma.recipeCategory.count({ where: { ownerId } })).toBe(1);
    for (const id of [inRoot.id, inChild.id, trashedInChild.id]) {
      expect((await prisma.recipe.findUnique({ where: { id } }))?.categoryId).toBe(target.id);
    }
  });

  it("unfiles every recipe in the subtree when deleting without a target", async () => {
    const ownerId = await createUser("meital");
    const root = await createCategory(ownerId, "אב");
    const child = await createCategory(ownerId, "בן", root.id);

    const inRoot = await prisma.recipe.create({
      data: { ownerId, title: "א", categoryId: root.id },
      select: { id: true },
    });
    const inChild = await prisma.recipe.create({
      data: { ownerId, title: "ב", categoryId: child.id },
      select: { id: true },
    });

    await expect(deleteCategory(ownerId, root.id)).resolves.toBe("אב");

    expect(await prisma.recipeCategory.count({ where: { ownerId } })).toBe(0);
    for (const id of [inRoot.id, inChild.id]) {
      const recipe = await prisma.recipe.findUnique({ where: { id } });
      expect(recipe).not.toBeNull();
      expect(recipe?.categoryId).toBeNull();
    }
  });

  it("refuses moving deleted-subtree recipes into the subtree itself", async () => {
    const ownerId = await createUser("meital");
    const root = await createCategory(ownerId, "אב");
    const child = await createCategory(ownerId, "בן", root.id);
    await prisma.recipe.create({ data: { ownerId, title: "א", categoryId: root.id } });

    await expect(
      deleteCategoryWithOptions(ownerId, root.id, { mode: "move", targetCategoryId: child.id }),
    ).rejects.toThrow("CATEGORY_TARGET_INVALID");
    await expect(
      deleteCategoryWithOptions(ownerId, root.id, { mode: "move" }),
    ).rejects.toThrow("CATEGORY_TARGET_REQUIRED");

    // Nothing was deleted by the refused attempts.
    expect(await prisma.recipeCategory.count({ where: { ownerId } })).toBe(2);
  });

  it("shares a folder by email with optional subfolders and updates the scope", async () => {
    const ownerId = await createUser("owner");
    const friendId = await createUser("friend");
    const root = await createCategory(ownerId, "אב");
    const child = await createCategory(ownerId, "בן", root.id);

    await expect(
      shareCategoryByEmails(ownerId, root.id, [" Friend@Test.Invalid "], true),
    ).resolves.toEqual({ ok: true, shared: 1, updated: 0, skippedSelf: false });
    expect(await sharedCategoryIdsForUser(friendId)).toEqual(new Set([root.id, child.id]));

    const shares = await listCategorySharesForOwner(ownerId);
    expect(shares).toHaveLength(1);
    expect(shares[0]).toMatchObject({
      categoryId: root.id,
      includeSubfolders: true,
      user: { id: friendId, email: "friend@test.invalid" },
    });

    // Re-sharing updates the "include subfolders" choice.
    await expect(
      shareCategoryByEmails(ownerId, root.id, ["friend@test.invalid"], false),
    ).resolves.toEqual({ ok: true, shared: 0, updated: 1, skippedSelf: false });
    expect(await sharedCategoryIdsForUser(friendId)).toEqual(new Set([root.id]));
  });

  it("rejects unknown emails, sharing with self, and foreign folders", async () => {
    const ownerId = await createUser("owner");
    const strangerId = await createUser("stranger");
    const root = await createCategory(ownerId, "אב");

    await expect(
      shareCategoryByEmails(ownerId, root.id, ["nobody@test.invalid"], true),
    ).resolves.toEqual({
      ok: false,
      reason: "unknownEmails",
      unknownEmails: ["nobody@test.invalid"],
    });
    await expect(
      shareCategoryByEmails(ownerId, root.id, ["owner@test.invalid"], true),
    ).resolves.toEqual({ ok: false, reason: "onlySelf" });
    await expect(
      shareCategoryByEmails(strangerId, root.id, ["owner@test.invalid"], true),
    ).resolves.toEqual({ ok: false, reason: "notFound" });

    expect(await prisma.categoryShare.count()).toBe(0);
  });

  it("lists folders shared with the user, with owner info, and removes a share", async () => {
    const ownerId = await createUser("owner");
    const friendId = await createUser("friend");
    const strangerId = await createUser("stranger");
    const root = await createCategory(ownerId, "אב");
    const child = await createCategory(ownerId, "בן", root.id);
    await shareCategoryByEmails(ownerId, root.id, ["friend@test.invalid"], true);

    const shared = await listSharedCategories(friendId);
    expect(shared.map((category) => category.id)).toEqual(
      expect.arrayContaining([root.id, child.id]),
    );
    expect(shared.find((category) => category.id === root.id)).toMatchObject({
      owner: { id: ownerId, displayName: "owner" },
      shareRootId: root.id,
      includeSubfolders: true,
    });

    const options = await listCategoryOptions(friendId);
    expect(options.find((option) => option.id === root.id)).toMatchObject({
      isShared: true,
      sharedBy: "owner",
    });
    await expect(listSharedCategories(strangerId)).resolves.toEqual([]);

    const [share] = await listCategorySharesForOwner(ownerId);
    // The recipient cannot remove the owner's share.
    await expect(removeCategoryShare(friendId, share.id)).resolves.toBeNull();
    await expect(removeCategoryShare(ownerId, share.id)).resolves.toMatchObject({
      categoryId: root.id,
      categoryName: "אב",
      userEmail: "friend@test.invalid",
    });
    expect(await sharedCategoryIdsForUser(friendId)).toEqual(new Set());
  });

  it("counts and moves recipes that other users added to a shared folder", async () => {
    const ownerId = await createUser("owner");
    const friendId = await createUser("friend");
    const root = await createCategory(ownerId, "אב");
    const child = await createCategory(ownerId, "בן", root.id);
    const target = await createCategory(ownerId, "יעד");
    await shareCategoryByEmails(ownerId, root.id, ["friend@test.invalid"], true);

    const byFriend = await prisma.recipe.create({
      data: { ownerId: friendId, title: "מהשותף", categoryId: child.id },
      select: { id: true },
    });

    const categories = await listCategories(ownerId);
    expect(categories.find((category) => category.id === child.id)).toMatchObject({
      recipeCount: 1,
      subtreeRecipeCount: 1,
    });

    const result = await deleteCategoryWithOptions(ownerId, root.id, {
      mode: "move",
      targetCategoryId: target.id,
    });
    expect(result).toMatchObject({ movedRecipes: 1, deletedFolderCount: 2 });
    expect(
      (await prisma.recipe.findUnique({ where: { id: byFriend.id } }))?.categoryId,
    ).toBe(target.id);
  });
});
