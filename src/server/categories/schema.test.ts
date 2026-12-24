import { describe, expect, it } from "vitest";

import { he } from "@/lib/i18n/he";

import {
  parseCategoryParentId,
  parseDeleteCategoryFormData,
  parseMoveRecipesFormData,
  parseShareCategoryFormData,
} from "./schema";

function moveForm(fields: Record<string, string>, recipeIds: string[] = ["r1", "r2"]): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  for (const id of recipeIds) form.append("recipeIds", id);
  return form;
}

describe("parseMoveRecipesFormData", () => {
  it("reads selected ids and an existing folder", () => {
    const result = parseMoveRecipesFormData(moveForm({ categoryId: "cat-1" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data).toEqual({
      recipeIds: ["r1", "r2"],
      categoryId: "cat-1",
      newCategoryName: "",
    });
  });

  it("deduplicates recipe ids and ignores blanks", () => {
    const result = parseMoveRecipesFormData(
      moveForm({ categoryId: "cat-1" }, ["r1", "r1", "  ", "r2"]),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.recipeIds).toEqual(["r1", "r2"]);
  });

  it("accepts a new folder name instead of an id", () => {
    const result = parseMoveRecipesFormData(
      moveForm({ categoryId: "__new__", newCategoryName: "  עוגות  " }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.categoryId).toBe("");
    expect(result.data.newCategoryName).toBe("עוגות");
  });

  it("requires a name when moving to a new folder", () => {
    const result = parseMoveRecipesFormData(
      moveForm({ categoryId: "__new__", newCategoryName: "   " }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toBe(he.categories.nameRequired);
  });

  it("requires at least one selected recipe", () => {
    const result = parseMoveRecipesFormData(moveForm({ categoryId: "cat-1" }, []));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toBe(he.categories.moveNoSelection);
  });

  it("treats an empty folder choice as unfiling", () => {
    const result = parseMoveRecipesFormData(moveForm({ categoryId: "" }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.categoryId).toBe("");
    expect(result.data.newCategoryName).toBe("");
  });
});

describe("parseCategoryParentId", () => {
  it("reads a parent id and treats empty/missing as top level", () => {
    const withParent = new FormData();
    withParent.set("parentId", "  cat-1  ");
    expect(parseCategoryParentId(withParent)).toBe("cat-1");

    const empty = new FormData();
    empty.set("parentId", "   ");
    expect(parseCategoryParentId(empty)).toBeNull();
    expect(parseCategoryParentId(new FormData())).toBeNull();
  });
});

describe("parseDeleteCategoryFormData", () => {
  it("reads the unfile mode by default and ignores a target", () => {
    const form = new FormData();
    form.set("id", "cat-1");
    const result = parseDeleteCategoryFormData(form);

    expect(result).toEqual({
      ok: true,
      data: { id: "cat-1", mode: "unfile", targetCategoryId: null },
    });
  });

  it("requires a target folder when moving the recipes", () => {
    const missing = new FormData();
    missing.set("id", "cat-1");
    missing.set("mode", "move");
    const missingResult = parseDeleteCategoryFormData(missing);
    expect(missingResult.ok).toBe(false);
    if (missingResult.ok) return;
    expect(missingResult.message).toBe(he.categories.deleteTargetRequired);

    const valid = new FormData();
    valid.set("id", "cat-1");
    valid.set("mode", "move");
    valid.set("targetCategoryId", " cat-2 ");
    expect(parseDeleteCategoryFormData(valid)).toEqual({
      ok: true,
      data: { id: "cat-1", mode: "move", targetCategoryId: "cat-2" },
    });
  });

  it("rejects a missing folder id", () => {
    expect(parseDeleteCategoryFormData(new FormData()).ok).toBe(false);
  });
});

describe("parseShareCategoryFormData", () => {
  function shareForm(fields: Record<string, string>): FormData {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return form;
  }

  it("parses, dedupes, and lowercases emails and reads the subfolder flag", () => {
    const result = parseShareCategoryFormData(
      shareForm({
        categoryId: "cat-1",
        emails: "Friend@Example.com, friend@example.com\nother@example.com",
        includeSubfolders: "1",
      }),
    );

    expect(result).toEqual({
      ok: true,
      data: {
        categoryId: "cat-1",
        emails: ["friend@example.com", "other@example.com"],
        includeSubfolders: true,
      },
    });
  });

  it("requires at least one email and rejects invalid addresses", () => {
    const empty = parseShareCategoryFormData(shareForm({ categoryId: "cat-1", emails: "  " }));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.message).toBe(he.categories.shareNoEmails);

    const invalid = parseShareCategoryFormData(
      shareForm({ categoryId: "cat-1", emails: "not-an-email" }),
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.message).toBe(he.categories.shareInvalidEmails("not-an-email"));
    }

    const missingCategory = parseShareCategoryFormData(
      shareForm({ emails: "friend@example.com" }),
    );
    expect(missingCategory.ok).toBe(false);
  });
});
