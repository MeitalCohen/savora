import Link from "next/link";

import type { ActivityAction } from "@/generated/prisma/enums";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import type { ActivityItemDto } from "@/server/activity/service";

/**
 * Shared presentation of the activity feed (admin overview, full feed, per-user view).
 * Everything shown here comes from the stored snapshot, so deleted recipes/users still render.
 */
export function ActivityList({
  items,
  showUser = true,
  emptyTitle,
  emptyBody,
}: {
  items: ActivityItemDto[];
  showUser?: boolean;
  emptyTitle?: string;
  emptyBody?: string;
}) {
  if (items.length === 0) {
    return (
      <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
        <p className="text-sm text-muted">{emptyTitle ?? he.admin.activity.empty}</p>
        {emptyBody ? <p className="max-w-md text-xs text-muted">{emptyBody}</p> : null}
      </div>
    );
  }

  return (
    <div className="card overflow-x-auto p-0">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b border-line bg-paper/60 text-xs text-muted">
          <tr>
            <th className="px-3 py-2.5 text-start font-medium">
              {he.admin.activity.table.action}
            </th>
            {showUser ? (
              <th className="px-3 py-2.5 text-start font-medium">
                {he.admin.activity.table.user}
              </th>
            ) : null}
            <th className="px-3 py-2.5 text-start font-medium">
              {he.admin.activity.table.target}
            </th>
            <th className="px-3 py-2.5 text-start font-medium">
              {he.admin.activity.table.details}
            </th>
            <th className="px-3 py-2.5 text-end font-medium">{he.admin.activity.table.time}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((item) => {
            const targetHref = activityTargetHref(item);
            const detail = activityDetail(item);

            return (
              <tr key={item.id} className="transition-colors hover:bg-paper/50">
                <td className="px-3 py-2.5 align-top">
                  <span className={cn("chip whitespace-nowrap", actionTone(item.action))}>
                    {he.admin.activity.action[item.action]}
                  </span>
                </td>
                {showUser ? (
                  <td className="whitespace-nowrap px-3 py-2.5 align-top">
                    {item.actor ? (
                      <Link
                        href={`/admin/users/${item.actor.id}`}
                        className="text-sm font-medium text-ink underline-offset-2 hover:text-accent hover:underline"
                      >
                        {item.actor.displayName}
                      </Link>
                    ) : (
                      <span className="text-sm text-muted">{he.admin.activity.unknownUser}</span>
                    )}
                  </td>
                ) : null}
                <td className="px-3 py-2.5 align-top">
                  {item.targetLabel ? (
                    targetHref ? (
                      <Link
                        href={targetHref}
                        className="break-words text-sm text-ink underline-offset-2 hover:text-accent hover:underline"
                      >
                        {item.targetLabel}
                      </Link>
                    ) : (
                      <span className="break-words text-sm text-ink">{item.targetLabel}</span>
                    )
                  ) : (
                    <span className="text-sm text-muted">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 align-top text-xs text-muted">
                  {detail ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 align-top text-end text-xs text-muted">
                  <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function actionTone(action: ActivityAction): string {
  if (
    action === "LOGIN_FAILED" ||
    action === "IMPORT_FAILED" ||
    action === "RECIPE_PURGED" ||
    action === "SHOPPING_LIST_DELETED" ||
    action === "TELEGRAM_DISCONNECTED" ||
    action === "MCP_TOKEN_REVOKED" ||
    action === "MCP_OAUTH_REVOKED" ||
    action === "USER_DISABLED" ||
    action === "USER_DELETED"
  ) {
    return "bg-danger-soft text-danger";
  }

  if (
    action === "LOGIN" ||
    action === "IMPORT_COMPLETED" ||
    action === "TELEGRAM_LINKED" ||
    action === "MCP_TOKEN_CREATED" ||
    action === "MCP_OAUTH_AUTHORIZED" ||
    action === "USER_ENABLED"
  ) {
    return "bg-success-soft text-success";
  }

  if (action === "USER_PASSWORD_RESET") return "bg-warning-soft text-warning";

  return "bg-paper text-muted";
}

function activityTargetHref(item: ActivityItemDto): string | null {
  if (!item.targetId) return null;
  if (item.action === "USER_DELETED") return null;

  switch (item.targetType) {
    case "recipe":
      return item.action === "RECIPE_PURGED" ? null : `/recipes/${item.targetId}`;
    case "import":
      return `/import/${item.targetId}`;
    case "shoppingList":
      return `/shopping-list/${item.targetId}`;
    case "issueReport":
      return `/admin/requests#request-${item.targetId}`;
    case "user":
      return `/admin/users/${item.targetId}`;
    default:
      return null;
  }
}

function activityDetail(item: ActivityItemDto): string | null {
  const meta = item.metadata;
  if (!meta) return null;

  switch (item.action) {
    case "RECIPE_COOKED": {
      const outcome = outcomeLabel(meta.outcome);
      if (!outcome) return null;
      const rating = numberValue(meta.rating);
      return `${he.admin.activity.details.outcome}: ${outcome}${
        rating !== null ? ` · ${rating}★` : ""
      }`;
    }
    case "IMPORT_SUBMITTED":
    case "IMPORT_COMPLETED":
    case "TELEGRAM_LINKED":
      return channelLabel(meta.channel);
    case "IMPORT_FAILED":
      return typeof meta.errorMessage === "string" ? meta.errorMessage : null;
    case "SHOPPING_ITEMS_ADDED": {
      const added = numberValue(meta.added);
      const recipes = numberValue(meta.recipes);
      const skipped = numberValue(meta.skipped);
      if (added === null || recipes === null || skipped === null) return null;
      return he.admin.activity.details.itemsAdded(added, recipes, skipped);
    }
    case "SHOPPING_CHECKED_CLEARED":
    case "SHOPPING_LIST_CLEARED": {
      const removed = numberValue(meta.removed);
      return removed === null ? null : he.admin.activity.details.itemsRemoved(removed);
    }
    case "LOGIN_FAILED": {
      if (typeof meta.reason !== "string") return null;
      const reasons = he.admin.activity.details.loginFailureReason;
      return meta.reason in reasons
        ? reasons[meta.reason as keyof typeof reasons]
        : null;
    }
    case "ISSUE_REPORTED": {
      if (typeof meta.category !== "string") return null;
      const categories = he.admin.requests.category;
      return meta.category in categories
        ? categories[meta.category as keyof typeof categories]
        : null;
    }
    case "ISSUE_STATUS_UPDATED": {
      if (typeof meta.status !== "string") return null;
      const statuses = he.admin.requests.status;
      return meta.status in statuses
        ? statuses[meta.status as keyof typeof statuses]
        : null;
    }
    case "ISSUE_REPLIED":
      return meta.role === "ADMIN"
        ? he.admin.requests.replyByAdmin
        : he.admin.requests.replyByUser;
    default:
      return null;
  }
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function outcomeLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value in he.outcome ? he.outcome[value as keyof typeof he.outcome] : null;
}

function channelLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const channels = he.admin.activity.channel;
  return value in channels ? channels[value as keyof typeof channels] : null;
}
