import { describe, expect, it } from "vitest";

import { categoryColor } from "./category-colors";

describe("categoryColor", () => {
  it("returns the same color for the same folder id", () => {
    expect(categoryColor("folder-1")).toEqual(categoryColor("folder-1"));
    expect(categoryColor("folder-1").color).toMatch(/^var\(--/);
    expect(categoryColor("folder-1").soft).toMatch(/^var\(--/);
  });

  it("spreads different folder ids over more than one color", () => {
    const colors = new Set(
      ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map(
        (id) => categoryColor(id).color,
      ),
    );
    expect(colors.size).toBeGreaterThan(1);
  });
});
