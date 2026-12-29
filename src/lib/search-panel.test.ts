import { describe, expect, it } from "vitest";

import { isSearchPanelCollapsed, searchPanelCookieName } from "./search-panel";

describe("search panel cookie helpers", () => {
  it("only treats an explicit collapsed value as minimized", () => {
    expect(isSearchPanelCollapsed("collapsed")).toBe(true);
    expect(isSearchPanelCollapsed("open")).toBe(false);
    expect(isSearchPanelCollapsed(undefined)).toBe(false);
  });

  it("keeps the minimized state independent per screen", () => {
    expect(searchPanelCookieName("library")).toBe("savora.search-panel.library");
    expect(searchPanelCookieName("library")).not.toBe(
      searchPanelCookieName("offline-library"),
    );
  });
});
