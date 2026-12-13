import { afterEach, describe, expect, it } from "vitest";

import { daysUntilPurge, purgeCutoff, trashRetentionDays } from "@/lib/trash";

const DAY = 24 * 60 * 60 * 1000;
const originalRetention = process.env.TRASH_RETENTION_DAYS;

afterEach(() => {
  if (originalRetention === undefined) delete process.env.TRASH_RETENTION_DAYS;
  else process.env.TRASH_RETENTION_DAYS = originalRetention;
});

describe("trashRetentionDays", () => {
  it("defaults to a week", () => {
    delete process.env.TRASH_RETENTION_DAYS;
    expect(trashRetentionDays()).toBe(7);
  });

  it("honours a positive configured value and ignores junk", () => {
    process.env.TRASH_RETENTION_DAYS = "3";
    expect(trashRetentionDays()).toBe(3);

    for (const junk of ["0", "-5", "abc", "3.5"]) {
      process.env.TRASH_RETENTION_DAYS = junk;
      expect(trashRetentionDays(), junk).toBe(7);
    }
  });
});

describe("purgeCutoff", () => {
  it("is exactly the retention window before now", () => {
    delete process.env.TRASH_RETENTION_DAYS;
    const now = new Date("2026-05-20T12:00:00.000Z");
    expect(purgeCutoff(now).toISOString()).toBe("2026-05-13T12:00:00.000Z");
  });
});

describe("daysUntilPurge", () => {
  const now = new Date("2026-05-20T12:00:00.000Z");

  it("counts whole days left", () => {
    expect(daysUntilPurge(new Date(now.getTime() - 0.5 * DAY), now)).toBe(7);
    expect(daysUntilPurge(new Date(now.getTime() - 6.5 * DAY), now)).toBe(1);
    expect(daysUntilPurge(new Date(now.getTime() - 3 * DAY), now)).toBe(4);
  });

  it("never goes negative once the window has passed", () => {
    expect(daysUntilPurge(new Date(now.getTime() - 7.2 * DAY), now)).toBe(0);
    expect(daysUntilPurge(new Date(now.getTime() - 30 * DAY), now)).toBe(0);
  });

  it("accepts ISO strings and tolerates invalid input", () => {
    expect(daysUntilPurge(new Date(now.getTime() - 2 * DAY).toISOString(), now)).toBe(5);
    expect(daysUntilPurge("not-a-date", now)).toBe(0);
  });
});
