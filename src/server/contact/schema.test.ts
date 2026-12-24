import { describe, expect, it } from "vitest";

import {
  issueReportFormSchema,
  issueReportNoteSchema,
  issueReportReplySchema,
  issueReportStatusSchema,
  parseIssueReportQuery,
} from "./schema";

describe("parseIssueReportQuery", () => {
  it("defaults to all filters and page 1", () => {
    expect(parseIssueReportQuery({})).toEqual({
      status: "all",
      category: "all",
      userId: "",
      from: "",
      to: "",
      page: 1,
      pageSize: 25,
    });
  });

  it("keeps valid filters and drops unknown enum values and bad dates", () => {
    expect(
      parseIssueReportQuery({
        status: "RESOLVED",
        category: "BUG",
        userId: "user-1",
        from: "2026-01-02",
        to: "not-a-date",
        page: "3",
        pageSize: "50",
      }),
    ).toEqual({
      status: "RESOLVED",
      category: "BUG",
      userId: "user-1",
      from: "2026-01-02",
      to: "",
      page: 3,
      pageSize: 50,
    });

    expect(
      parseIssueReportQuery({ status: "nope", category: "nope", page: "-2", pageSize: "999" }),
    ).toMatchObject({ status: "all", category: "all", page: 1, pageSize: 25 });
  });
});

describe("issueReportFormSchema", () => {
  it("accepts a valid report and defaults missing context", () => {
    const parsed = issueReportFormSchema.safeParse({
      category: "BUG",
      subject: "  שגיאה  ",
      message: "  תיאור  ",
      source: "ERROR_PAGE",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toMatchObject({
        category: "BUG",
        subject: "שגיאה",
        message: "תיאור",
        source: "ERROR_PAGE",
        pageUrl: "",
        errorCode: "",
        errorMessage: "",
      });
    }
  });

  it("rejects an empty subject or message and caps their length", () => {
    expect(
      issueReportFormSchema.safeParse({ subject: " ", message: "תיאור" }).success,
    ).toBe(false);
    expect(
      issueReportFormSchema.safeParse({ subject: "נושא", message: " " }).success,
    ).toBe(false);
    expect(
      issueReportFormSchema.safeParse({ subject: "x".repeat(151), message: "תיאור" }).success,
    ).toBe(false);
    expect(
      issueReportFormSchema.safeParse({ subject: "נושא", message: "x".repeat(4001) }).success,
    ).toBe(false);
  });
});

describe("admin schemas", () => {
  it("validates status updates and notes", () => {
    expect(issueReportStatusSchema.safeParse({ id: "r1", status: "RESOLVED" }).success).toBe(true);
    expect(issueReportStatusSchema.safeParse({ id: "r1", status: "NOPE" }).success).toBe(false);
    expect(issueReportNoteSchema.safeParse({ id: "r1", note: "הערה" }).success).toBe(true);
    expect(issueReportNoteSchema.safeParse({ id: "", note: "הערה" }).success).toBe(false);
    expect(issueReportNoteSchema.safeParse({ id: "r1", note: "x".repeat(2001) }).success).toBe(false);
  });

  it("validates reply bodies", () => {
    expect(issueReportReplySchema.safeParse({ id: "r1", body: "  תשובה  " }).success).toBe(true);
    expect(issueReportReplySchema.safeParse({ id: "r1", body: "   " }).success).toBe(false);
    expect(issueReportReplySchema.safeParse({ id: "", body: "תשובה" }).success).toBe(false);
    expect(
      issueReportReplySchema.safeParse({ id: "r1", body: "x".repeat(4001) }).success,
    ).toBe(false);
  });
});
