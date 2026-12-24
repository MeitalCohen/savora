import { describe, expect, it } from "vitest";

import { parseActivityQuery, parsePageParam } from "./schema";

describe("parseActivityQuery", () => {
  it("parses valid filters and pagination", () => {
    expect(
      parseActivityQuery({
        userId: " user-1 ",
        action: "RECIPE_CREATED",
        from: "2026-01-01",
        to: "2026-01-31",
        page: "3",
      }),
    ).toEqual({
      userId: "user-1",
      action: "RECIPE_CREATED",
      from: "2026-01-01",
      to: "2026-01-31",
      page: 3,
    });
  });

  it("falls back to unfiltered defaults for stale or malformed values", () => {
    expect(
      parseActivityQuery({
        action: "NOT_AN_ACTION",
        from: "01/01/2026",
        to: "someday",
        page: "not-a-number",
      }),
    ).toEqual({
      userId: "",
      action: "all",
      from: "",
      to: "",
      page: 1,
    });
  });

  it("takes the first value when a parameter is repeated", () => {
    expect(parseActivityQuery({ action: ["LOGOUT", "LOGIN"], page: ["2", "9"] })).toMatchObject({
      action: "LOGOUT",
      page: 2,
    });
  });
});

describe("parsePageParam", () => {
  it("defaults to page 1 and ignores non-positive values", () => {
    expect(parsePageParam({})).toBe(1);
    expect(parsePageParam({ page: "0" })).toBe(1);
    expect(parsePageParam({ page: "-2" })).toBe(1);
    expect(parsePageParam({ page: "4" })).toBe(4);
  });
});
