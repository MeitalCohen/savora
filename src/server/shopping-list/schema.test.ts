import { describe, expect, it } from "vitest";

import {
  MAX_LIST_NAME_LENGTH,
  MAX_RECIPES_PER_EXPORT,
  parseOptionalListName,
  parseRecipeIdsQuery,
  parseSelectedRecipeIds,
  parseShoppingListItemFormData,
  parseShoppingListNameFormData,
  parseShoppingListTarget,
} from "./schema";

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

describe("parseShoppingListItemFormData", () => {
  it("trims the fields and keeps an unknown quantity as wording", () => {
    const parsed = parseShoppingListItemFormData(
      form({ name: "  חופן שקדים  ", quantity: "חופן", unit: "  ", recipeId: "" }),
    );

    expect(parsed).toEqual({
      ok: true,
      data: { name: "חופן שקדים", quantity: "חופן", unit: "", recipeId: "" },
    });
  });

  it("rejects an item without a name", () => {
    const parsed = parseShoppingListItemFormData(form({ name: "   " }));

    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.issues).toContainEqual({ path: "name", message: expect.any(String) });
  });

  it("rejects a name that is too long", () => {
    const parsed = parseShoppingListItemFormData(form({ name: "x".repeat(201) }));
    expect(parsed.ok).toBe(false);
  });
});

describe("parseShoppingListNameFormData", () => {
  it("trims and accepts a list name", () => {
    expect(parseShoppingListNameFormData(form({ name: "  קניות לשבוע  " }))).toEqual({
      ok: true,
      data: { name: "קניות לשבוע" },
    });
  });

  it("rejects a blank or oversized name", () => {
    expect(parseShoppingListNameFormData(form({ name: "   " })).ok).toBe(false);
    expect(
      parseShoppingListNameFormData(form({ name: "x".repeat(MAX_LIST_NAME_LENGTH + 1) })).ok,
    ).toBe(false);
  });
});

describe("parseShoppingListTarget", () => {
  it("treats a missing field, an empty value, or 'new' as create-new", () => {
    expect(parseShoppingListTarget(new FormData())).toBeNull();
    expect(parseShoppingListTarget(form({ listId: "" }))).toBeNull();
    expect(parseShoppingListTarget(form({ listId: "new" }))).toBeNull();
  });

  it("returns an existing list id, trimmed and capped", () => {
    expect(parseShoppingListTarget(form({ listId: "  list-1  " }))).toBe("list-1");
    expect(parseShoppingListTarget(form({ listId: "x".repeat(200) }))).toHaveLength(100);
  });
});

describe("parseOptionalListName", () => {
  it("returns a trimmed name or an empty string", () => {
    expect(parseOptionalListName(form({ listName: "  מסיבה  " }))).toBe("מסיבה");
    expect(parseOptionalListName(new FormData())).toBe("");
    expect(parseOptionalListName(form({ listName: "x".repeat(200) }))).toHaveLength(
      MAX_LIST_NAME_LENGTH,
    );
  });
});

describe("parseSelectedRecipeIds", () => {
  it("dedupes, drops blanks, and caps the selection", () => {
    const formData = new FormData();
    formData.append("recipeIds", "a");
    formData.append("recipeIds", "b");
    formData.append("recipeIds", "a");
    formData.append("recipeIds", "  ");
    formData.append("recipeIds", " c ");

    expect(parseSelectedRecipeIds(formData)).toEqual(["a", "b", "c"]);

    const many = new FormData();
    for (let index = 0; index < MAX_RECIPES_PER_EXPORT + 10; index += 1) {
      many.append("recipeIds", `recipe-${index}`);
    }
    expect(parseSelectedRecipeIds(many)).toHaveLength(MAX_RECIPES_PER_EXPORT);
  });

  it("returns an empty list when nothing is selected", () => {
    expect(parseSelectedRecipeIds(new FormData())).toEqual([]);
  });
});

describe("parseRecipeIdsQuery", () => {
  it("reads repeated and comma-separated ids, dedupes, and caps", () => {
    expect(parseRecipeIdsQuery(["a", "b,a", "  ", "c"])).toEqual(["a", "b", "c"]);
    expect(parseRecipeIdsQuery(" a,b ")).toEqual(["a", "b"]);
    expect(parseRecipeIdsQuery(undefined)).toEqual([]);

    const many = Array.from(
      { length: MAX_RECIPES_PER_EXPORT + 10 },
      (_, index) => `recipe-${index}`,
    );
    expect(parseRecipeIdsQuery(many)).toHaveLength(MAX_RECIPES_PER_EXPORT);
  });
});
