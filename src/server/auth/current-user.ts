import { cache } from "react";

import { redirect } from "next/navigation";

import { prisma } from "@/server/db";

import { readSessionUserId } from "./session";

export type CurrentUser = {
  id: string;
  username: string;
  displayName: string;
};

/**
 * Resolves the signed-in owner for the current request (memoized per request).
 * Returns null instead of redirecting so callers can decide what to do.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const userId = await readSessionUserId();
  if (!userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, displayName: true },
  });
  return user ?? null;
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
