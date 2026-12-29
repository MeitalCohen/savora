import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

import {
  hashInviteToken,
  MAX_INVITE_TOKEN_LENGTH,
  MIN_INVITE_TOKEN_LENGTH,
} from "./invites";
import { hashPassword } from "./password";
import { signupSchema } from "./schema";
import { isSignupEnabled } from "./signup-policy";

export type RegisterFailure =
  | "invalid"
  | "emailTaken"
  | "usernameTaken"
  | "inviteRequired"
  | "inviteInvalid";

export type RegisterResult =
  | { ok: true; userId: string }
  | { ok: false; reason: RegisterFailure };

class InviteConsumptionError extends Error {
  constructor() {
    super("Invite token was already consumed.");
    this.name = "InviteConsumptionError";
  }
}

/**
 * Creates a new account. Email is the sign-in identifier and is only format-checked — there
 * is no verification mail. Both email and username are unique.
 *
 * When public signup is closed (`SIGNUP_ENABLED=false`), a valid, unused invitation token is
 * required. Registration and token consumption happen in one transaction, so a link can never
 * create two accounts even under concurrent submits. When signup is open, a token is optional:
 * a valid one is consumed when supplied, an invalid one is ignored.
 */
export async function registerUser(input: {
  email: string;
  username: string;
  password: string;
  inviteToken?: string | null;
}): Promise<RegisterResult> {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };

  const { email, username, password } = parsed.data;
  const signupOpen = isSignupEnabled();
  const rawInvite = (input.inviteToken ?? "").trim();
  const hasInvite = rawInvite !== "";

  if (!signupOpen && !hasInvite) return { ok: false, reason: "inviteRequired" };

  // Look the invite up before hashing the password so an invalid link fails fast. The real
  // single-use check happens again atomically when the account is created.
  let inviteId: string | null = null;
  if (hasInvite) {
    const malformed =
      rawInvite.length < MIN_INVITE_TOKEN_LENGTH || rawInvite.length > MAX_INVITE_TOKEN_LENGTH;
    if (!malformed) {
      const invite = await prisma.inviteToken.findUnique({
        where: { tokenHash: hashInviteToken(rawInvite) },
        select: { id: true, expiresAt: true, usedAt: true, revokedAt: true },
      });
      if (
        invite &&
        invite.usedAt === null &&
        invite.revokedAt === null &&
        invite.expiresAt > new Date()
      ) {
        inviteId = invite.id;
      }
    }
    if (inviteId === null && !signupOpen) return { ok: false, reason: "inviteInvalid" };
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email }, { username }] },
    select: { email: true },
  });
  if (existing) {
    return { ok: false, reason: existing.email === email ? "emailTaken" : "usernameTaken" };
  }

  const passwordHash = await hashPassword(password);

  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { email, username, displayName: username, passwordHash },
        select: { id: true },
      });

      if (inviteId !== null) {
        const now = new Date();
        const consumed = await tx.inviteToken.updateMany({
          where: {
            id: inviteId,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now, usedById: created.id },
        });
        // Another request redeemed the link between our lookup and this update. Roll back the
        // account so the invitation stays genuinely single-use.
        if (consumed.count !== 1) throw new InviteConsumptionError();
      }

      return created;
    });

    await logActivity({
      userId: user.id,
      action: "USER_SIGNED_UP",
      targetType: "user",
      targetId: user.id,
      targetLabel: username,
    });

    if (inviteId !== null) {
      await logActivity({
        userId: user.id,
        action: "INVITE_REDEEMED",
        targetType: "invite",
        targetId: inviteId,
        targetLabel: username,
        metadata: { username },
      });
    }

    return { ok: true, userId: user.id };
  } catch (error) {
    if (error instanceof InviteConsumptionError) {
      return { ok: false, reason: "inviteInvalid" };
    }
    // A concurrent signup can sneak between the check above and the insert. The unique
    // constraint is the real guard; translate it back into the same user-facing reason.
    if ((error as { code?: unknown }).code === "P2002") {
      const conflict = await prisma.user.findFirst({
        where: { OR: [{ email }, { username }] },
        select: { email: true },
      });
      return { ok: false, reason: conflict?.email === email ? "emailTaken" : "usernameTaken" };
    }
    throw error;
  }
}
