import { createHash, randomBytes } from "node:crypto";

import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

/**
 * Registration invitations.
 *
 * An admin creates a single-use link and sends it to someone directly (WhatsApp, email, ...).
 * The holder can register even when public signup is closed (`SIGNUP_ENABLED=false`). Only the
 * SHA-256 hash of the random token is stored; the plaintext exists only in the link shown once
 * at creation, mirroring the password-reset token design.
 */

const TOKEN_BYTES = 32;
/** The token is 43 base64url characters; bounds keep obviously malformed input out of the DB. */
export const MIN_INVITE_TOKEN_LENGTH = 20;
export const MAX_INVITE_TOKEN_LENGTH = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_INVITE_TTL_DAYS = 7;
export const MIN_INVITE_TTL_DAYS = 1;
export const MAX_INVITE_TTL_DAYS = 90;
export const INVITE_TTL_DAY_OPTIONS = [1, 7, 30, 90] as const;

const MAX_NOTE_LENGTH = 120;

export type InviteStatus = "active" | "used" | "expired" | "revoked";

export type InviteFailure = "forbidden" | "notFound" | "alreadyUsed";

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type CreateInviteResult =
  | {
      ok: true;
      id: string;
      /** Plaintext token. Never stored; shown to the admin exactly once. */
      token: string;
      note: string | null;
      expiresAt: Date;
    }
  | { ok: false; reason: InviteFailure };

/**
 * Creates a new invitation. Re-checks that the actor is an active admin inside the service,
 * because Server Actions are reachable by direct POST.
 */
export async function createInvite(
  actorId: string,
  input: { note?: string | null; expiresInDays?: number | null } = {},
): Promise<CreateInviteResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };

  const note = (input.note ?? "").trim().slice(0, MAX_NOTE_LENGTH);
  const requestedDays = input.expiresInDays ?? DEFAULT_INVITE_TTL_DAYS;
  const days = clampDays(requestedDays);
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const expiresAt = new Date(Date.now() + days * DAY_MS);

  const row = await prisma.inviteToken.create({
    data: {
      tokenHash: hashInviteToken(token),
      note: note === "" ? null : note,
      createdById: actorId,
      expiresAt,
    },
    select: { id: true, note: true, expiresAt: true },
  });

  await logActivity({
    userId: actorId,
    action: "INVITE_CREATED",
    targetType: "invite",
    targetId: row.id,
    targetLabel: row.note ?? "הזמנה",
    metadata: { expiresAt: row.expiresAt.toISOString(), expiresInDays: days },
  });

  return { ok: true, id: row.id, token, note: row.note, expiresAt: row.expiresAt };
}

export type InviteState = { valid: true; id: string } | { valid: false; state: InviteStatus | "invalid" };

/** Whether the token behind `rawToken` can still be used to register. */
export async function inspectInvite(
  rawToken: string | null | undefined,
  now: Date = new Date(),
): Promise<InviteState> {
  const token = (rawToken ?? "").trim();
  if (token.length < MIN_INVITE_TOKEN_LENGTH || token.length > MAX_INVITE_TOKEN_LENGTH) {
    return { valid: false, state: "invalid" };
  }

  const row = await prisma.inviteToken.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    select: { id: true, expiresAt: true, usedAt: true, revokedAt: true },
  });
  if (!row) return { valid: false, state: "invalid" };
  if (row.usedAt !== null) return { valid: false, state: "used" };
  if (row.revokedAt !== null) return { valid: false, state: "revoked" };
  if (row.expiresAt <= now) return { valid: false, state: "expired" };
  return { valid: true, id: row.id };
}

export type InviteDto = {
  id: string;
  note: string | null;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  usedByUsername: string | null;
  createdByUsername: string;
};

/** Lists the most recent invitations for the admin screen. Never includes the token hash. */
export async function listInvites(limit = 100): Promise<InviteDto[]> {
  const rows = await prisma.inviteToken.findMany({
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(1, Math.trunc(limit)), 500),
    select: {
      id: true,
      note: true,
      expiresAt: true,
      usedAt: true,
      revokedAt: true,
      createdAt: true,
      usedBy: { select: { username: true } },
      createdBy: { select: { username: true } },
    },
  });

  const now = new Date();
  return rows.map((row) => ({
    id: row.id,
    note: row.note,
    status: inviteStatus(row, now),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    usedAt: row.usedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    usedByUsername: row.usedBy?.username ?? null,
    createdByUsername: row.createdBy.username,
  }));
}

export type RevokeInviteResult = { ok: true } | { ok: false; reason: InviteFailure };

/** Invalidates an unused invitation. A redeemed invite cannot be revoked (the account exists). */
export async function revokeInvite(
  actorId: string,
  inviteId: string,
): Promise<RevokeInviteResult> {
  if (!(await isActiveAdmin(actorId))) return { ok: false, reason: "forbidden" };

  const invite = await prisma.inviteToken.findUnique({
    where: { id: inviteId },
    select: { id: true, note: true, usedAt: true, revokedAt: true },
  });
  if (!invite) return { ok: false, reason: "notFound" };
  if (invite.usedAt !== null) return { ok: false, reason: "alreadyUsed" };
  if (invite.revokedAt !== null) return { ok: true };

  await prisma.inviteToken.update({
    where: { id: inviteId },
    data: { revokedAt: new Date() },
  });

  await logActivity({
    userId: actorId,
    action: "INVITE_REVOKED",
    targetType: "invite",
    targetId: inviteId,
    targetLabel: invite.note ?? "הזמנה",
  });

  return { ok: true };
}

export function inviteStatus(
  invite: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): InviteStatus {
  if (invite.usedAt !== null) return "used";
  if (invite.revokedAt !== null) return "revoked";
  if (invite.expiresAt <= now) return "expired";
  return "active";
}

async function isActiveAdmin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isAdmin: true, disabledAt: true },
  });
  return user !== null && user.isAdmin && user.disabledAt === null;
}

function clampDays(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_INVITE_TTL_DAYS;
  return Math.min(MAX_INVITE_TTL_DAYS, Math.max(MIN_INVITE_TTL_DAYS, Math.trunc(value)));
}
