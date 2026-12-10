import { describe, expect, it } from "vitest";

import { formatDate, parseDateInput, toDateInputValue } from "@/lib/dates";

describe("parseDateInput", () => {
  it("parses YYYY-MM-DD into a UTC noon anchor", () => {
    const date = parseDateInput("2026-03-14");
    expect(date?.toISOString()).toBe("2026-03-14T12:00:00.000Z");
  });

  it("rejects malformed and impossible dates", () => {
    expect(parseDateInput("")).toBeNull();
    expect(parseDateInput("14/03/2026")).toBeNull();
    expect(parseDateInput("2026-02-30")).toBeNull();
    expect(parseDateInput("2026-13-01")).toBeNull();
  });
});

describe("toDateInputValue", () => {
  it("round-trips a date through the input format", () => {
    const parsed = parseDateInput("2026-03-14");
    expect(parsed).not.toBeNull();
    expect(toDateInputValue(parsed as Date)).toBe("2026-03-14");
  });

  it("keeps the calendar day stable in Asia/Jerusalem", () => {
    expect(toDateInputValue(new Date("2026-01-01T00:30:00Z"))).toBe("2026-01-01");
    expect(toDateInputValue(new Date("2026-01-01T21:30:00Z"))).toBe("2026-01-01");
  });
});

describe("formatDate", () => {
  it("formats in Hebrew", () => {
    const formatted = formatDate("2026-03-14T12:00:00.000Z");
    expect(formatted).toContain("2026");
    expect(formatted).toContain("מרץ");
  });

  it("returns an empty string for invalid input", () => {
    expect(formatDate("not-a-date")).toBe("");
  });
});
