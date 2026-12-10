import { prisma } from "@/server/db";

import { verifyPassword } from "./password";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
} from "./login-limiter";

export type AuthenticateResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "invalid" | "rateLimited" };

/**
 * A syntactically valid hash used when the username does not exist, so an attacker
 * cannot tell "no such user" from "wrong password" by response timing.
 */
const DUMMY_HASH =
  "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

/**
 * Verifies credentials and applies the login throttle.
 *
 * Kept free of cookies/redirects so the website, the future Telegram channel, or tests
 * can all reuse the same rule set.
 */
export async function authenticate(
  rawUsername: string,
  password: string,
): Promise<AuthenticateResult> {
  const username = rawUsername.trim().toLowerCase();
  if (username === "" || password === "") return { ok: false, reason: "invalid" };

  const limit = checkLoginRateLimit(username);
  if (!limit.allowed) return { ok: false, reason: "rateLimited" };

  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, passwordHash: true },
  });

  const isValid = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !isValid) {
    recordLoginFailure(username);
    return { ok: false, reason: "invalid" };
  }

  clearLoginFailures(username);
  return { ok: true, userId: user.id };
}
