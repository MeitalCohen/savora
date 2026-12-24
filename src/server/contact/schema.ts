import { z } from "zod";

import type { IssueReportCategory, IssueReportStatus } from "@/generated/prisma/enums";
import { he } from "@/lib/i18n/he";

import { ISSUE_REPORT_SOURCES } from "@/lib/report-link";

/** Closed vocabularies shared by the contact form and the admin request center. */
export const ISSUE_REPORT_CATEGORIES = [
  "BUG",
  "CONTENT",
  "SUGGESTION",
  "OTHER",
] as const satisfies readonly IssueReportCategory[];

export const ISSUE_REPORT_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "RESOLVED",
] as const satisfies readonly IssueReportStatus[];

export type IssueReportCategoryValue = (typeof ISSUE_REPORT_CATEGORIES)[number];
export type IssueReportStatusValue = (typeof ISSUE_REPORT_STATUSES)[number];

export const ISSUE_REPORT_PAGE_SIZE = 25;
export const ISSUE_REPORT_PAGE_SIZES = [10, 25, 50] as const;
export type IssueReportPageSize = (typeof ISSUE_REPORT_PAGE_SIZES)[number];

export const issueReportFormSchema = z.object({
  category: z.enum(ISSUE_REPORT_CATEGORIES).default("OTHER"),
  subject: z
    .string()
    .trim()
    .min(1, he.contact.subjectRequired)
    .max(150, he.contact.subjectTooLong),
  message: z
    .string()
    .trim()
    .min(1, he.contact.messageRequired)
    .max(4000, he.contact.messageTooLong),
  source: z.enum(ISSUE_REPORT_SOURCES).default("MANUAL"),
  pageUrl: z.string().trim().max(1000).default(""),
  errorCode: z.string().trim().max(100).default(""),
  errorMessage: z.string().trim().max(2000).default(""),
});

export type IssueReportFormValues = z.infer<typeof issueReportFormSchema>;

export const issueReportStatusSchema = z.object({
  id: z.string().trim().min(1).max(200),
  status: z.enum(ISSUE_REPORT_STATUSES),
});

export const issueReportNoteSchema = z.object({
  id: z.string().trim().min(1).max(200),
  note: z.string().trim().max(2000),
});

export const issueReportReplySchema = z.object({
  id: z.string().trim().min(1).max(200),
  body: z
    .string()
    .trim()
    .min(1, he.contact.replyRequired)
    .max(4000, he.contact.replyTooLong),
});

export type IssueReportReplyValues = z.infer<typeof issueReportReplySchema>;

export type IssueReportQuery = {
  status: IssueReportStatusValue | "all";
  category: IssueReportCategoryValue | "all";
  userId: string;
  from: string;
  to: string;
  page: number;
  pageSize: IssueReportPageSize;
};

type QueryParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function dateInput(value: string): string {
  const text = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function pageNumber(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * Parses the admin request-center query string. Tolerant by design, like the activity feed:
 * a hand-edited or stale URL falls back to "all" filters instead of throwing.
 */
export function parseIssueReportQuery(params: QueryParams): IssueReportQuery {
  const rawStatus = first(params.status);
  const rawCategory = first(params.category);
  const rawPageSize = Number.parseInt(first(params.pageSize), 10);

  return {
    status: ISSUE_REPORT_STATUSES.includes(rawStatus as IssueReportStatusValue)
      ? (rawStatus as IssueReportStatusValue)
      : "all",
    category: ISSUE_REPORT_CATEGORIES.includes(rawCategory as IssueReportCategoryValue)
      ? (rawCategory as IssueReportCategoryValue)
      : "all",
    userId: first(params.userId).trim().slice(0, 200),
    from: dateInput(first(params.from)),
    to: dateInput(first(params.to)),
    page: pageNumber(first(params.page)),
    pageSize: ISSUE_REPORT_PAGE_SIZES.includes(rawPageSize as IssueReportPageSize)
      ? (rawPageSize as IssueReportPageSize)
      : ISSUE_REPORT_PAGE_SIZE,
  };
}
