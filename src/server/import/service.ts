import type { Prisma } from "@/generated/prisma/client";
import type {
  ImportStage,
  ImportStatus,
  InputChannel,
} from "@/generated/prisma/enums";

import { prisma } from "@/server/db";
import { logActivity } from "@/server/activity/service";
import { isRabbitMqConfigured } from "@/server/events/config";
import { enqueueBotImportEvent } from "@/server/events/service";

import { IMPORT_ERROR_MESSAGES, type ImportErrorCode } from "./errors";
import { validateImportUrl } from "./url-guard";

/**
 * Import job submission and inspection.
 *
 * This is the seam every channel uses: the website today, Telegram next. It validates the URL
 * early (so a bad link never becomes a job) and persists the job before any network work, so a
 * crash leaves an inspectable record instead of a lost request.
 */

export type ImportJobDto = {
  id: string;
  submittedUrl: string;
  status: ImportStatus;
  stage: ImportStage;
  errorCode: ImportErrorCode | null;
  errorMessage: string | null;
  recipeId: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};

export type SubmitImportResult =
  | { ok: true; jobId: string }
  | { ok: false; code: ImportErrorCode; message: string };

export async function submitImport(input: {
  ownerId: string;
  url: string;
  inputChannel: InputChannel;
}): Promise<SubmitImportResult> {
  const validated = validateImportUrl(input.url);
  if (!validated.ok) {
    return { ok: false, code: validated.code, message: IMPORT_ERROR_MESSAGES[validated.code] };
  }

  // A disabled account is blocked at the shared seam, so neither the website, the Telegram bot,
  // nor the bot API can submit imports on its behalf.
  const owner = await prisma.user.findUnique({
    where: { id: input.ownerId },
    select: { disabledAt: true },
  });
  if (!owner) {
    return { ok: false, code: "UNKNOWN", message: IMPORT_ERROR_MESSAGES.UNKNOWN };
  }
  if (owner.disabledAt !== null) {
    return {
      ok: false,
      code: "ACCOUNT_DISABLED",
      message: IMPORT_ERROR_MESSAGES.ACCOUNT_DISABLED,
    };
  }

  const job = await prisma.importJob.create({
    data: {
      ownerId: input.ownerId,
      submittedUrl: validated.url.toString(),
      inputChannel: input.inputChannel,
      status: "QUEUED",
      stage: "VALIDATE_URL",
    },
    select: { id: true },
  });

  await logActivity({
    userId: input.ownerId,
    action: "IMPORT_SUBMITTED",
    targetType: "import",
    targetId: job.id,
    targetLabel: validated.url.toString(),
    metadata: { channel: input.inputChannel },
  });

  // Bot API imports publish an event; website and Telegram imports do not. Enqueue only when a
  // broker is configured, so a local setup without RabbitMQ simply has no bot events. A failure
  // here must not lose the import job itself.
  if (input.inputChannel === "BOT" && isRabbitMqConfigured()) {
    try {
      await enqueueBotImportEvent(job.id);
    } catch (error) {
      console.error(`[import] could not enqueue bot event for job ${job.id}`, error);
    }
  }

  return { ok: true, jobId: job.id };
}

export async function getImportJob(ownerId: string, jobId: string): Promise<ImportJobDto | null> {
  const job = await prisma.importJob.findFirst({ where: { id: jobId, ownerId } });
  return job ? toImportJobDto(job) : null;
}

/**
 * Bot API lookup: a job by id without an owner (trusted API token). A disabled owner's job is
 * hidden too, matching the owner-scoped website lookup and the bot's revoked access.
 */
export async function getImportJobById(jobId: string): Promise<ImportJobDto | null> {
  const job = await prisma.importJob.findFirst({
    where: { id: jobId, owner: { disabledAt: null } },
  });
  return job ? toImportJobDto(job) : null;
}

export async function listRecentImportJobs(ownerId: string, limit = 5): Promise<ImportJobDto[]> {
  const jobs = await prisma.importJob.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return jobs.map(toImportJobDto);
}

/** How far back a user's import history goes. */
export const IMPORT_HISTORY_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_HISTORY_PAGE_SIZE = 10;
const MAX_HISTORY_PAGE_SIZE = 50;

export type ImportHistoryPageDto = {
  items: ImportJobDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

/** Rolling start of the import-history window. */
export function importHistoryStart(now: Date = new Date()): Date {
  return new Date(now.getTime() - IMPORT_HISTORY_DAYS * DAY_MS);
}

function positiveInt(value: number | undefined, fallback: number): number {
  const parsed = Math.trunc(Number(value ?? fallback));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * One page of the owner's URL-import history for the last 30 days, newest first.
 * Owner-scoped like every other lookup here; a stale or hand-edited `page` clamps to the
 * last page instead of returning an empty list.
 */
export async function listImportHistory(
  ownerId: string,
  options: { page?: number; pageSize?: number; now?: Date } = {},
): Promise<ImportHistoryPageDto> {
  const pageSize = Math.min(
    positiveInt(options.pageSize, DEFAULT_HISTORY_PAGE_SIZE),
    MAX_HISTORY_PAGE_SIZE,
  );
  const where: Prisma.ImportJobWhereInput = {
    ownerId,
    createdAt: { gte: importHistoryStart(options.now) },
  };

  const total = await prisma.importJob.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(positiveInt(options.page, 1), pageCount);

  const jobs = await prisma.importJob.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });

  return {
    items: jobs.map(toImportJobDto),
    total,
    page,
    pageSize,
    pageCount,
  };
}

/** Jobs a worker may safely pick up: queued, or running long enough to be considered dead. */
export async function findNextPendingJob(staleBefore: Date): Promise<{ id: string } | null> {
  return prisma.importJob.findFirst({
    where: {
      OR: [{ status: "QUEUED" }, { status: "RUNNING", updatedAt: { lt: staleBefore } }],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
}

type ImportJobRow = {
  id: string;
  submittedUrl: string;
  status: ImportStatus;
  stage: ImportStage;
  errorCode: string | null;
  errorMessage: string | null;
  recipeId: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
};

export function toImportJobDto(job: ImportJobRow): ImportJobDto {
  return {
    id: job.id,
    submittedUrl: job.submittedUrl,
    status: job.status,
    stage: job.stage,
    errorCode: job.errorCode as ImportErrorCode | null,
    errorMessage: job.errorMessage,
    recipeId: job.recipeId,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
  };
}
