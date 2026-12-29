import { createHash, randomBytes } from "node:crypto";

import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";
import { buildPasswordResetEmail } from "@/server/email/password-reset-email";
import { sendEmail } from "@/server/email/send";

import { AttemptWindow } from "./login-limiter";
import { hashPassword } from "./password";
import { emailSchema, passwordSchema } from "./schema";

export const PASSWORD_RESET_TTL_MINUTES = 60;
const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60 * 1000;

export const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;
export const MAX_PASSWORD_RESET_REQUESTS = 3;
/** Process-wide ceiling so rotating addresses cannot turn the endpoint into an email cannon. */
export const MAX_GLOBAL_PASSWORD_RESET_REQUESTS = 30;

const TOKEN_BYTES = 32;
/** The token is 43 base64url characters; bounds keep obviously malformed input out of the DB. */
const MIN_TOKEN_LENGTH = 20;
const MAX_TOKEN_LENGTH = 200;

const resetRequests = new AttemptWindow(1000);
const globalResetRequests = new AttemptWindow(1);
const GLOBAL_KEY = "all";

export type RequestPasswordResetResult =
  | { ok: true }
  | { ok: false; reason: "invalidEmail" | "rateLimited" };

export type ResetPasswordResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalidToken" | "invalidPassword" };

/**
 * Public origin for links in emails. Mirrors the MCP/APP_BASE_URL rule: an origin only, so a
 * misconfigured path-prefixed or placeholder value is rejected instead of emailed in a broken link.
 */
function appOrigin(): string | null {
  const value = (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (value === "") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.search !== "" || url.hash !== "") return null;
    if (url.username !== "" || url.password !== "") return null;
    if (url.pathname !== "/") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Only the SHA-256 digest of the random token is ever persisted. */
export function hashPasswordResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Starts a password reset. The response is deliberately the same whether the address belongs to
 * an account or not (no email enumeration); only real, enabled accounts get a token and an email.
 * Invalid addresses and rate limiting still return distinct reasons, because those depend only on
 * the submitted input, not on whether an account exists.
 */
export async function requestPasswordReset(
  rawEmail: string,
): Promise<RequestPasswordResetResult> {
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) return { ok: false, reason: "invalidEmail" };
  const email = parsed.data;

  const limit = resetRequests.reserve(
    email,
    MAX_PASSWORD_RESET_REQUESTS,
    PASSWORD_RESET_WINDOW_MS,
  );
  if (!limit.allowed) return { ok: false, reason: "rateLimited" };

  const globalLimit = globalResetRequests.reserve(
    GLOBAL_KEY,
    MAX_GLOBAL_PASSWORD_RESET_REQUESTS,
    PASSWORD_RESET_WINDOW_MS,
  );
  if (!globalLimit.allowed) return { ok: false, reason: "rateLimited" };

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, disabledAt: true },
  });
  if (!user || user.disabledAt !== null) return { ok: true };

  const origin = appOrigin();
  if (!origin) {
    console.error("[password-reset] APP_BASE_URL is missing or invalid; no reset email sent");
    return { ok: true };
  }

  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
  const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(token)}`;

  // Requesting a new link invalidates any earlier unused link for this account.
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashPasswordResetToken(token), expiresAt },
    }),
  ]);

  const content = buildPasswordResetEmail({
    resetUrl,
    expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
  });
  const sent = await sendEmail({ to: user.email, ...content });
  if (!sent.ok) {
    console.error(`[password-reset] reset email was not sent (${sent.reason})`);
  }

  return { ok: true };
}

/** Whether the link behind `rawToken` can still be used (shown on the reset page). */
export async function inspectPasswordResetToken(
  rawToken: string,
  now: Date = new Date(),
): Promise<{ valid: boolean }> {
  const token = rawToken.trim();
  if (token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) return { valid: false };

  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashPasswordResetToken(token) },
    select: {
      expiresAt: true,
      usedAt: true,
      user: { select: { disabledAt: true } },
    },
  });

  if (!row || row.usedAt !== null || row.expiresAt <= now) return { valid: false };
  if (!row.user || row.user.disabledAt !== null) return { valid: false };
  return { valid: true };
}

/**
 * Consumes a single-use reset token and sets a new password. Bumping `sessionVersion` signs out
 * every existing session. Expired, used, unknown, and disabled-account tokens all share one
 * failure reason so the page cannot be used to probe account state.
 */
export async function resetPassword(
  rawToken: string,
  newPassword: string,
  now: Date = new Date(),
): Promise<ResetPasswordResult> {
  const token = rawToken.trim();
  if (token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "invalidToken" };
  }

  const parsedPassword = passwordSchema.safeParse(newPassword);
  if (!parsedPassword.success) return { ok: false, reason: "invalidPassword" };

  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashPasswordResetToken(token) },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      usedAt: true,
      user: { select: { username: true, disabledAt: true } },
    },
  });
  if (
    !row ||
    row.usedAt !== null ||
    row.expiresAt <= now ||
    !row.user ||
    row.user.disabledAt !== null
  ) {
    return { ok: false, reason: "invalidToken" };
  }

  // Hash outside the transaction: scrypt is intentionally slow and must not hold a DB lock.
  const passwordHash = await hashPassword(parsedPassword.data);

  const consumed = await prisma.$transaction(async (tx) => {
    // Conditional consume makes the token strictly single-use even under concurrent submits.
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: row.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return false;

    await tx.passwordResetToken.updateMany({
      where: { userId: row.userId, usedAt: null },
      data: { usedAt: now },
    });

    await tx.user.update({
      where: { id: row.userId },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });

    return true;
  });

  if (!consumed) return { ok: false, reason: "invalidToken" };

  await logActivity({
    userId: row.userId,
    action: "USER_PASSWORD_RESET",
    targetType: "user",
    targetId: row.userId,
    targetLabel: row.user.username,
    metadata: { via: "email" },
  });

  return { ok: true, userId: row.userId };
}

/** Removes reset tokens past their expiry (called by the maintenance sweep). */
export async function purgePasswordResetTokens(now: Date = new Date()): Promise<number> {
  const result = await prisma.passwordResetToken.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  return result.count;
}

/** Exposed for tests only. */
export function resetPasswordRateLimitForTests(): void {
  resetRequests.clearAll();
  globalResetRequests.clearAll();
}
