import { cookies } from "next/headers";

import { prisma } from "@/server/db";

import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  signSessionToken,
  verifySessionToken,
  verifySessionTokenClaims,
  type SessionClaims,
} from "./session-token";

export { SESSION_COOKIE };

export async function createSession(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { sessionVersion: true },
  });
  if (!user) throw new Error("Cannot create a session for a missing user.");

  const token = await signSessionToken(userId, user.sessionVersion);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

/** The signed user id plus the session version claim, for DB-backed revocation checks. */
export async function readSessionClaims(): Promise<SessionClaims | null> {
  const store = await cookies();
  return verifySessionTokenClaims(store.get(SESSION_COOKIE)?.value);
}

export async function readSessionUserId(): Promise<string | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}
