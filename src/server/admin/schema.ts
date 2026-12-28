import { ActivityAction } from "@/generated/prisma/enums";

/** Every activity action, in the order the enum declares them. */
export const ACTIVITY_ACTIONS = Object.values(ActivityAction);

export type ActivityActionValue = (typeof ACTIVITY_ACTIONS)[number];

export const ACTIVITY_PAGE_SIZE = 25;

/** Page size for the admin users table. */
export const ADMIN_USERS_PAGE_SIZE = 20;

export type ActivityQuery = {
  userId: string;
  action: ActivityActionValue | "all";
  from: string;
  to: string;
  page: number;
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
 * Parses the activity-feed query string. Tolerant by design: a hand-edited or stale URL falls
 * back to "all" filters instead of throwing, like the library query parser.
 */
export function parseActivityQuery(params: QueryParams): ActivityQuery {
  const rawAction = first(params.action);

  return {
    userId: first(params.userId).trim().slice(0, 200),
    action: ACTIVITY_ACTIONS.includes(rawAction as ActivityActionValue)
      ? (rawAction as ActivityActionValue)
      : "all",
    from: dateInput(first(params.from)),
    to: dateInput(first(params.to)),
    page: pageNumber(first(params.page)),
  };
}

/** Reads a single `?page=` parameter for paginated sub-views (e.g. one user's activity). */
export function parsePageParam(params: QueryParams): number {
  return pageNumber(first(params.page));
}
