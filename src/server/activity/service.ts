import type { ActivityAction } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/server/db";

/**
 * Activity log.
 *
 * A single append-only feed for the admin area: every key action across the website, the
 * Telegram bot, the bot API, and the admin screens writes one row. Logging is best-effort —
 * a failure to record an activity must never break the action the user asked for — so errors
 * are reported to the server log and swallowed.
 *
 * `userId` is the actor. For admin actions on an account, the actor is the admin and the
 * affected account is in `targetType` / `targetId`, so both "what did this user do" and
 * "what happened to this user" can be answered.
 */

export type ActivityMetadata = Record<string, string | number | boolean | null | undefined>;

export type LogActivityInput = {
  userId: string | null;
  action: ActivityAction;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  metadata?: ActivityMetadata | null;
};

export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        userId: input.userId,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        // Snapshot values are for display; keep them bounded so a huge URL cannot bloat the feed.
        targetLabel: input.targetLabel ? input.targetLabel.slice(0, 500) : null,
        metadataJson: input.metadata ? JSON.stringify(input.metadata) : null,
      },
    });
  } catch (error) {
    console.error(`[activity] could not record ${input.action}`, error);
  }
}

export type ActivityItemDto = {
  id: string;
  action: ActivityAction;
  actor: { id: string; username: string; displayName: string } | null;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  metadata: ActivityMetadata | null;
  createdAt: string;
};

export type ListActivityInput = {
  /** Only rows whose actor is this user. */
  userId?: string | null;
  /** Rows whose actor OR affected account is this user (for the per-user view). */
  involvesUserId?: string | null;
  action?: ActivityAction | "all";
  /** Inclusive start of the range. */
  from?: Date | null;
  /** Exclusive end of the range. */
  to?: Date | null;
  page?: number;
  pageSize?: number;
};

export type ActivityPageDto = {
  items: ActivityItemDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const DEFAULT_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How long activity rows are kept before being swept. Configurable, default 90 days. */
export function activityRetentionDays(): number {
  const configured = Number(process.env.ACTIVITY_RETENTION_DAYS);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_RETENTION_DAYS;
}

/**
 * Removes activity rows older than the retention window. Called by the worker loop and
 * opportunistically when the admin area is opened, so the feed stays bounded even without
 * the worker running.
 */
export async function purgeOldActivity(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - activityRetentionDays() * DAY_MS);
  const result = await prisma.activityLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return result.count;
}

export async function listActivity(input: ListActivityInput = {}): Promise<ActivityPageDto> {
  const pageSize = Math.min(
    Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE)),
    MAX_PAGE_SIZE,
  );

  const where: Prisma.ActivityLogWhereInput = {};
  if (input.userId) where.userId = input.userId;
  if (input.involvesUserId) {
    where.OR = [
      { userId: input.involvesUserId },
      { targetType: "user", targetId: input.involvesUserId },
    ];
  }
  if (input.action && input.action !== "all") where.action = input.action;
  if (input.from || input.to) {
    where.createdAt = {
      ...(input.from ? { gte: input.from } : {}),
      ...(input.to ? { lt: input.to } : {}),
    };
  }

  const total = await prisma.activityLog.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // A stale/hand-edited page beyond the end shows the last page instead of an empty table.
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1)), pageCount);

  const rows = await prisma.activityLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: {
      user: { select: { id: true, username: true, displayName: true } },
    },
  });

  return {
    items: rows.map(toActivityItemDto),
    total,
    page,
    pageSize,
    pageCount,
  };
}

type ActivityRow = {
  id: string;
  action: ActivityAction;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  metadataJson: string | null;
  createdAt: Date;
  user: { id: string; username: string; displayName: string } | null;
};

function toActivityItemDto(row: ActivityRow): ActivityItemDto {
  return {
    id: row.id,
    action: row.action,
    actor: row.user,
    targetType: row.targetType,
    targetId: row.targetId,
    targetLabel: row.targetLabel,
    metadata: parseMetadata(row.metadataJson),
    createdAt: row.createdAt.toISOString(),
  };
}

function parseMetadata(raw: string | null): ActivityMetadata | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as ActivityMetadata;
    }
    return null;
  } catch {
    return null;
  }
}
