import { cache } from "react";

import { notFound, redirect } from "next/navigation";

import { prisma } from "@/server/db";

import { readSessionClaims } from "./session";

export type CurrentUser = {
  id: string;
  username: string;
  email: string;
  displayName: string;
  avatar: string | null;
  isAdmin: boolean;
  offlineEnabled: boolean;
};

/**
 * Resolves the signed-in owner for the current request (memoized per request).
 * Returns null instead of redirecting so callers can decide what to do.
 *
 * A disabled account is treated as signed out, and the token's session version must still match
 * the account's `sessionVersion`. That second check is what makes a password reset (which bumps
 * the version) revoke sessions that were already open, even though the token itself is stateless.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await readSessionClaims();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      username: true,
      email: true,
      displayName: true,
      avatar: true,
      isAdmin: true,
      offlineEnabled: true,
      disabledAt: true,
      sessionVersion: true,
    },
  });
  if (!user || user.disabledAt !== null) return null;
  if (user.sessionVersion !== session.sessionVersion) return null;

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    avatar: user.avatar,
    isAdmin: user.isAdmin,
    offlineEnabled: user.offlineEnabled,
  };
});

/**
 * Use in pages/layouts and in every Server Action. Server Actions are reachable by
 * direct POST, so authorization must be checked inside the action itself, not only
 * by hiding UI.
 */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Same as requireUser, plus an admin check. Non-admins get a 404 so the admin area's
 * existence is not revealed to regular accounts.
 */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.isAdmin) notFound();
  return user;
}
