import type { Prisma } from "@/generated/prisma/client";
import type {
  IssueReportAuthorRole,
  IssueReportCategory,
  IssueReportStatus,
} from "@/generated/prisma/enums";

import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

/**
 * Issue reports / "contact us" requests.
 *
 * A user submits a report from `/contact` (manually or with error context captured by the
 * error boundary / failed import page). The row lands in the admin Request Center
 * (`/admin/requests`). Reports survive account deletion (`userId` becomes null), so the admin
 * keeps the error history. Only active admins may read the full list or change a status.
 *
 * Each report is a conversation: the report itself is the first user message, and replies live
 * in `IssueReportMessage`. The reporter sees the thread and progress at `/contact/[id]`; the
 * admin sees and answers the same thread in the request center.
 */

export type CreateIssueReportInput = {
  userId: string | null;
  category: IssueReportCategory;
  subject: string;
  message: string;
  source?: string;
  pageUrl?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  userAgent?: string | null;
};

export type IssueReportMutationFailure = "forbidden" | "notFound";
export type IssueReportMutationResult =
  | { ok: true }
  | { ok: false; reason: IssueReportMutationFailure };

export type IssueReportUserDto = {
  id: string;
  username: string;
  displayName: string;
};

export type IssueReportMessageDto = {
  id: string;
  authorRole: IssueReportAuthorRole;
  author: IssueReportUserDto | null;
  body: string;
  createdAt: string;
};

export type IssueReportItemDto = {
  id: string;
  category: IssueReportCategory;
  subject: string;
  message: string;
  source: string;
  pageUrl: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  userAgent: string | null;
  status: IssueReportStatus;
  adminNote: string | null;
  reporter: IssueReportUserDto | null;
  resolvedAt: string | null;
  resolvedBy: IssueReportUserDto | null;
  messages: IssueReportMessageDto[];
  createdAt: string;
  updatedAt: string;
};

export type IssueReportCounts = {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
};

export type ListIssueReportsInput = {
  status?: IssueReportStatus | "all";
  category?: IssueReportCategory | "all";
  userId?: string | null;
  /** Inclusive start of the range. */
  from?: Date | null;
  /** Exclusive end of the range. */
  to?: Date | null;
  page?: number;
  pageSize?: number;
};

export type IssueReportPageDto = {
  items: IssueReportItemDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  counts: IssueReportCounts;
};

export type UserIssueReportSummaryDto = {
  id: string;
  subject: string;
  category: IssueReportCategory;
  status: IssueReportStatus;
  createdAt: string;
  updatedAt: string;
  replyCount: number;
  lastMessage: {
    authorRole: IssueReportAuthorRole;
    body: string;
    createdAt: string;
  } | null;
};

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const userSelect = { id: true, username: true, displayName: true } as const;

const reportInclude = {
  user: { select: userSelect },
  resolvedBy: { select: userSelect },
  messages: {
    orderBy: { createdAt: "asc" },
    include: { author: { select: userSelect } },
  },
} satisfies Prisma.IssueReportInclude;

type IssueReportRow = Prisma.IssueReportGetPayload<{ include: typeof reportInclude }>;

function emptyToNull(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text === "" ? null : text;
}

/** Persists one report and records it in the activity feed (best effort). */
export async function createIssueReport(
  input: CreateIssueReportInput,
): Promise<{ id: string }> {
  const row = await prisma.issueReport.create({
    data: {
      userId: input.userId,
      category: input.category,
      subject: input.subject,
      message: input.message,
      source: input.source ?? "MANUAL",
      pageUrl: emptyToNull(input.pageUrl),
      errorCode: emptyToNull(input.errorCode),
      errorMessage: emptyToNull(input.errorMessage),
      userAgent: emptyToNull(input.userAgent),
    },
    select: { id: true },
  });

  await logActivity({
    userId: input.userId,
    action: "ISSUE_REPORTED",
    targetType: "issueReport",
    targetId: row.id,
    targetLabel: input.subject.slice(0, 500),
    metadata: {
      category: input.category,
      source: input.source ?? "MANUAL",
      errorCode: emptyToNull(input.errorCode),
    },
  });

  return row;
}

/** Overall counts for the request-center header cards (independent of the active filter). */
export async function countIssueReports(): Promise<IssueReportCounts> {
  const groups = await prisma.issueReport.groupBy({
    by: ["status"],
    _count: { _all: true },
  });

  const counts: IssueReportCounts = { total: 0, open: 0, inProgress: 0, resolved: 0 };
  for (const group of groups) {
    const count = group._count._all;
    counts.total += count;
    if (group.status === "OPEN") counts.open = count;
    else if (group.status === "IN_PROGRESS") counts.inProgress = count;
    else if (group.status === "RESOLVED") counts.resolved = count;
  }
  return counts;
}

/** Number of requests that still need the admin's attention (badge in the admin nav). */
export async function countOpenIssueReports(): Promise<number> {
  return prisma.issueReport.count({ where: { status: { not: "RESOLVED" } } });
}

export async function listIssueReports(
  input: ListIssueReportsInput = {},
): Promise<IssueReportPageDto> {
  const pageSize = Math.min(
    Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE)),
    MAX_PAGE_SIZE,
  );

  const where: Prisma.IssueReportWhereInput = {};
  if (input.status && input.status !== "all") where.status = input.status;
  if (input.category && input.category !== "all") where.category = input.category;
  if (input.userId) where.userId = input.userId;
  if (input.from || input.to) {
    where.createdAt = {
      ...(input.from ? { gte: input.from } : {}),
      ...(input.to ? { lt: input.to } : {}),
    };
  }

  const [total, counts] = await Promise.all([
    prisma.issueReport.count({ where }),
    countIssueReports(),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // A stale/hand-edited page beyond the end shows the last page instead of an empty list.
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1)), pageCount);

  const rows = await prisma.issueReport.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: reportInclude,
  });

  return {
    items: rows.map(toIssueReportItemDto),
    total,
    page,
    pageSize,
    pageCount,
    counts,
  };
}

export async function getIssueReport(id: string): Promise<IssueReportItemDto | null> {
  const row = await prisma.issueReport.findUnique({
    where: { id },
    include: reportInclude,
  });
  return row ? toIssueReportItemDto(row) : null;
}

/** Owner-scoped read for `/contact/[id]` — another user's report resolves to null. */
export async function getUserIssueReport(
  userId: string,
  id: string,
): Promise<IssueReportItemDto | null> {
  const row = await prisma.issueReport.findFirst({
    where: { id, userId },
    include: reportInclude,
  });
  return row ? toIssueReportItemDto(row) : null;
}

export type ListUserIssueReportsInput = {
  page?: number;
  pageSize?: number;
};

export type UserIssueReportPageDto = {
  items: UserIssueReportSummaryDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

const USER_LIST_PAGE_SIZE = 10;
const USER_LIST_MAX_PAGE_SIZE = 50;

/** The signed-in user's own reports, newest activity first (for the `/contact` list). */
export async function listUserIssueReports(
  userId: string,
  input: ListUserIssueReportsInput = {},
): Promise<UserIssueReportPageDto> {
  const pageSize = Math.min(
    Math.max(1, Math.trunc(input.pageSize ?? USER_LIST_PAGE_SIZE)),
    USER_LIST_MAX_PAGE_SIZE,
  );

  const total = await prisma.issueReport.count({ where: { userId } });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // A stale/hand-edited page beyond the end shows the last page instead of an empty list.
  const page = Math.min(Math.max(1, Math.trunc(input.page ?? 1)), pageCount);

  const rows = await prisma.issueReport.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      subject: true,
      category: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { messages: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { authorRole: true, body: true, createdAt: true },
      },
    },
  });

  return {
    items: rows.map((row) => {
      const last = row.messages[0] ?? null;
      return {
        id: row.id,
        subject: row.subject,
        category: row.category,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        replyCount: row._count.messages,
        lastMessage: last
          ? {
              authorRole: last.authorRole,
              body: last.body,
              createdAt: last.createdAt.toISOString(),
            }
          : null,
      };
    }),
    total,
    page,
    pageSize,
    pageCount,
  };
}

/**
 * Moves a request to a new status. RESOLVED stamps `resolvedAt` / `resolvedById`; reopening
 * clears them. Idempotent: re-selecting the current status is a no-op without a duplicate log.
 */
export async function updateIssueReportStatus(
  actorId: string,
  id: string,
  status: IssueReportStatus,
): Promise<IssueReportMutationResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };

  const existing = await prisma.issueReport.findUnique({
    where: { id },
    select: { id: true, status: true, subject: true },
  });
  if (!existing) return { ok: false, reason: "notFound" };
  if (existing.status === status) return { ok: true };

  await prisma.issueReport.update({
    where: { id },
    data: {
      status,
      resolvedAt: status === "RESOLVED" ? new Date() : null,
      resolvedById: status === "RESOLVED" ? actorId : null,
    },
  });

  await logActivity({
    userId: actorId,
    action: "ISSUE_STATUS_UPDATED",
    targetType: "issueReport",
    targetId: id,
    targetLabel: existing.subject.slice(0, 500),
    metadata: { from: existing.status, status },
  });

  return { ok: true };
}

/** Saves the admin-only internal note on a request. An empty note clears it. */
export async function saveIssueReportNote(
  actorId: string,
  id: string,
  note: string,
): Promise<IssueReportMutationResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };

  const existing = await prisma.issueReport.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) return { ok: false, reason: "notFound" };

  await prisma.issueReport.update({
    where: { id },
    data: { adminNote: emptyToNull(note) },
  });

  return { ok: true };
}

export type AddIssueReportMessageInput = {
  reportId: string;
  actorId: string;
  actorRole: IssueReportAuthorRole;
  body: string;
};

/**
 * Appends a reply to a report's conversation.
 *
 * A user can only reply to their own report; an admin must be an active admin. An admin reply
 * moves an OPEN report to IN_PROGRESS, and a user reply to a RESOLVED report reopens it.
 */
export async function addIssueReportMessage(
  input: AddIssueReportMessageInput,
): Promise<IssueReportMutationResult> {
  const body = input.body.trim();
  if (body === "" || body.length > 4000) return { ok: false, reason: "notFound" };

  if (input.actorRole === "ADMIN") {
    if (!(await isActiveAdmin(input.actorId))) return { ok: false, reason: "forbidden" };
  }

  const report = await prisma.issueReport.findUnique({
    where: { id: input.reportId },
    select: { id: true, userId: true, status: true, subject: true },
  });
  if (!report) return { ok: false, reason: "notFound" };

  if (input.actorRole === "USER") {
    if (report.userId !== input.actorId) return { ok: false, reason: "forbidden" };
    const actor = await prisma.user.findUnique({
      where: { id: input.actorId },
      select: { disabledAt: true },
    });
    if (!actor || actor.disabledAt !== null) return { ok: false, reason: "forbidden" };
  }

  let nextStatus = report.status;
  if (input.actorRole === "ADMIN" && report.status === "OPEN") nextStatus = "IN_PROGRESS";
  if (input.actorRole === "USER" && report.status === "RESOLVED") nextStatus = "OPEN";

  await prisma.$transaction([
    prisma.issueReportMessage.create({
      data: {
        reportId: report.id,
        authorId: input.actorId,
        authorRole: input.actorRole,
        body,
      },
    }),
    prisma.issueReport.update({
      where: { id: report.id },
      data: {
        status: nextStatus,
        ...(nextStatus !== report.status ? { resolvedAt: null, resolvedById: null } : {}),
      },
    }),
  ]);

  if (nextStatus !== report.status) {
    await logActivity({
      userId: input.actorId,
      action: "ISSUE_STATUS_UPDATED",
      targetType: "issueReport",
      targetId: report.id,
      targetLabel: report.subject.slice(0, 500),
      metadata: { from: report.status, status: nextStatus, automatic: true },
    });
  }

  await logActivity({
    userId: input.actorId,
    action: "ISSUE_REPLIED",
    targetType: "issueReport",
    targetId: report.id,
    targetLabel: report.subject.slice(0, 500),
    metadata: { role: input.actorRole },
  });

  return { ok: true };
}

async function isActiveAdmin(actorId: string): Promise<boolean> {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: { isAdmin: true, disabledAt: true },
  });
  return actor !== null && actor.isAdmin && actor.disabledAt === null;
}

function toIssueReportItemDto(row: IssueReportRow): IssueReportItemDto {
  return {
    id: row.id,
    category: row.category,
    subject: row.subject,
    message: row.message,
    source: row.source,
    pageUrl: row.pageUrl,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    userAgent: row.userAgent,
    status: row.status,
    adminNote: row.adminNote,
    reporter: row.user,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    resolvedBy: row.resolvedBy,
    messages: row.messages.map((message) => ({
      id: message.id,
      authorRole: message.authorRole,
      author: message.author,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
