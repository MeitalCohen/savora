import type {
  ImportStage,
  ImportStatus,
  InputChannel,
} from "@/generated/prisma/enums";

import { prisma } from "@/server/db";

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

  return { ok: true, jobId: job.id };
}

export async function getImportJob(ownerId: string, jobId: string): Promise<ImportJobDto | null> {
  const job = await prisma.importJob.findFirst({ where: { id: jobId, ownerId } });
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
