/**
 * Builds the `/contact` link with the error context attached as query parameters.
 *
 * The contact page copies the values into hidden form fields, so the admin sees the same
 * error message / code / page the user saw. Values are capped so a huge error or URL cannot
 * produce an unbounded link.
 */
export const ISSUE_REPORT_SOURCES = [
  "MANUAL",
  "ERROR_PAGE",
  "IMPORT",
  "CONVERSATION_IMPORT",
  "SIGNUP",
] as const;

export type IssueReportSource = (typeof ISSUE_REPORT_SOURCES)[number];

export type ReportLinkContext = {
  source?: IssueReportSource;
  category?: string;
  subject?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  pageUrl?: string | null;
};

const MAX_SUBJECT = 150;
const MAX_ERROR_CODE = 100;
const MAX_ERROR_MESSAGE = 2000;
const MAX_PAGE_URL = 1000;

function clean(value: string | null | undefined, max: number): string {
  return (value ?? "").trim().slice(0, max);
}

export function buildReportHref(context: ReportLinkContext): string {
  const params = new URLSearchParams();
  if (context.source) params.set("source", context.source);
  if (context.category) params.set("category", context.category);

  const subject = clean(context.subject, MAX_SUBJECT);
  if (subject) params.set("subject", subject);

  const errorCode = clean(context.errorCode, MAX_ERROR_CODE);
  if (errorCode) params.set("errorCode", errorCode);

  const errorMessage = clean(context.errorMessage, MAX_ERROR_MESSAGE);
  if (errorMessage) params.set("errorMessage", errorMessage);

  const pageUrl = clean(context.pageUrl, MAX_PAGE_URL);
  if (pageUrl) params.set("pageUrl", pageUrl);

  const query = params.toString();
  return query ? `/contact?${query}` : "/contact";
}
