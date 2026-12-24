import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

import { verifyPassword } from "./password";
import {
  clearLoginFailures,
  releaseGlobalLoginAttempt,
  releaseLoginAttempt,
  reserveGlobalLoginAttempt,
  reserveLoginAttempt,
} from "./login-limiter";

export type AuthenticateResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalid" | "rateLimited" | "disabled" };

/**
 * A syntactically valid hash used when the email does not exist, so an attacker
 * cannot tell "no such user" from "wrong password" by response timing.
 */
const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

/**
 * Verifies credentials and applies the login throttle.
 *
 * Sign-in is by email; the address is only format-checked at the boundary, never verified.
 * Kept free of cookies/redirects so the website, the future Telegram channel, or tests
 * can all reuse the same rule set.
 */
export async function authenticate(
  rawEmail: string,
  password: string,
): Promise<AuthenticateResult> {
  const email = rawEmail.trim().toLowerCase();
  if (email === "" || password === "") return { ok: false, reason: "invalid" };

  // Reserve synchronously, before the first await: a concurrent burst must not all pass the
  // same check while the first scrypt is still running. The reservation doubles as the failure
  // record for invalid credentials; a successful login clears it below.
  const limit = reserveLoginAttempt(email);
  if (!limit.allowed) return { ok: false, reason: "rateLimited" };

  const globalLimit = reserveGlobalLoginAttempt();
  if (!globalLimit.allowed) {
    releaseLoginAttempt(email);
    return { ok: false, reason: "rateLimited" };
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, disabledAt: true },
  });

  const isValid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !isValid) {
    await logActivity({
      userId: user?.id ?? null,
      action: "LOGIN_FAILED",
      targetType: "email",
      targetLabel: email,
      metadata: { reason: "invalid" },
    });
    return { ok: false, reason: "invalid" };
  }

  if (user.disabledAt !== null) {
    await logActivity({
      userId: user.id,
      action: "LOGIN_FAILED",
      targetType: "email",
      targetLabel: email,
      metadata: { reason: "disabled" },
    });
    return { ok: false, reason: "disabled" };
  }

  clearLoginFailures(email);
  releaseGlobalLoginAttempt();
  await logActivity({ userId: user.id, action: "LOGIN" });
  return { ok: true, userId: user.id };
}
