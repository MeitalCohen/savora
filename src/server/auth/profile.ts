import { isAllowedAvatar } from "@/lib/avatar";
import { logActivity } from "@/server/activity/service";
import { prisma } from "@/server/db";

import { hashPassword, verifyPassword } from "./password";
import {
  changePasswordSchema,
  emailSchema,
  profileDetailsSchema,
} from "./schema";

export type ProfileFailure =
  | "invalid"
  | "notFound"
  | "emailTaken"
  | "usernameTaken"
  | "wrongPassword";

export type ProfileMutationResult =
  | { ok: true }
  | { ok: false; reason: ProfileFailure };

/** Updates the public handle and display name. Guests cannot reach this without a session. */
export async function updateProfileDetails(
  userId: string,
  input: { username: string; displayName: string },
): Promise<ProfileMutationResult> {
  const parsed = profileDetailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };

  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { username: true },
  });
  if (!current) return { ok: false, reason: "notFound" };

  const { username, displayName } = parsed.data;

  if (username !== current.username) {
    const conflict = await prisma.user.findFirst({
      where: { username, id: { not: userId } },
      select: { id: true },
    });
    if (conflict) return { ok: false, reason: "usernameTaken" };
  }

  await prisma.user.update({ where: { id: userId }, data: { username, displayName } });

  await logActivity({
    userId,
    action: "USER_PROFILE_UPDATED",
    targetType: "user",
    targetId: userId,
    targetLabel: username,
  });

  return { ok: true };
}

/** Changes the sign-in address. Only the format and uniqueness are checked — no verification. */
export async function updateUserEmail(
  userId: string,
  rawEmail: string,
): Promise<ProfileMutationResult> {
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const email = parsed.data;

  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, username: true },
  });
  if (!current) return { ok: false, reason: "notFound" };
  if (current.email === email) return { ok: true };

  const conflict = await prisma.user.findFirst({
    where: { email, id: { not: userId } },
    select: { id: true },
  });
  if (conflict) return { ok: false, reason: "emailTaken" };

  await prisma.user.update({ where: { id: userId }, data: { email } });

  await logActivity({
    userId,
    action: "USER_EMAIL_CHANGED",
    targetType: "user",
    targetId: userId,
    targetLabel: current.username,
  });

  return { ok: true };
}

/** Stores an emoji avatar, or clears it (empty string) to fall back to initials. */
export async function updateUserAvatar(
  userId: string,
  rawAvatar: string,
): Promise<ProfileMutationResult> {
  const avatar = rawAvatar === "" ? null : rawAvatar;
  if (avatar !== null && !isAllowedAvatar(avatar)) {
    return { ok: false, reason: "invalid" };
  }

  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { username: true },
  });
  if (!current) return { ok: false, reason: "notFound" };

  await prisma.user.update({ where: { id: userId }, data: { avatar } });

  await logActivity({
    userId,
    action: "USER_PROFILE_UPDATED",
    targetType: "user",
    targetId: userId,
    targetLabel: current.username,
  });

  return { ok: true };
}

/**
 * Turns the device-local offline library on or off for this account. The flag is the profile
 * configuration; the actual recipe snapshot and service worker cache live on each device.
 */
export async function updateUserOfflineEnabled(
  userId: string,
  enabled: boolean,
): Promise<ProfileMutationResult> {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { username: true },
  });
  if (!current) return { ok: false, reason: "notFound" };

  await prisma.user.update({ where: { id: userId }, data: { offlineEnabled: enabled } });

  await logActivity({
    userId,
    action: "USER_PROFILE_UPDATED",
    targetType: "user",
    targetId: userId,
    targetLabel: current.username,
    metadata: { offlineEnabled: enabled },
  });

  return { ok: true };
}

/**
 * Changes the password after verifying the current one. Bumping `sessionVersion` revokes every
 * other open session; the caller re-issues this browser's session so the user stays signed in.
 */
export async function changeUserPassword(
  userId: string,
  input: { currentPassword: string; newPassword: string },
): Promise<ProfileMutationResult> {
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { username: true, passwordHash: true },
  });
  if (!user) return { ok: false, reason: "notFound" };

  const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!valid) return { ok: false, reason: "wrongPassword" };

  const passwordHash = await hashPassword(parsed.data.newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, sessionVersion: { increment: 1 } },
  });

  await logActivity({
    userId,
    action: "USER_PASSWORD_CHANGED",
    targetType: "user",
    targetId: userId,
    targetLabel: user.username,
  });

  return { ok: true };
}
