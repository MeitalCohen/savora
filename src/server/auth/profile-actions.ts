"use server";

import { revalidatePath } from "next/cache";

import { he } from "@/lib/i18n/he";

import { deleteOwnAccount } from "./account";
import { requireUser } from "./current-user";
import {
  changeUserPassword,
  updateProfileDetails,
  updateUserAvatar,
  updateUserEmail,
  updateUserOfflineEnabled,
  type ProfileFailure,
  type ProfileMutationResult,
} from "./profile";
import { createSession } from "./session";

export type ProfileActionState = { error: string | null; message: string | null };
export type DeleteOwnAccountState = { error: string | null };

export async function updateProfileDetailsAction(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const user = await requireUser();
  const result = await updateProfileDetails(user.id, {
    username: stringField(formData.get("username")),
    displayName: stringField(formData.get("displayName")),
  });

  return finish(result, he.profile.detailsSaved);
}

export async function updateAvatarAction(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const user = await requireUser();
  const result = await updateUserAvatar(user.id, stringField(formData.get("avatar")));

  return finish(result, he.profile.avatarSaved);
}

export async function updateEmailAction(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const user = await requireUser();
  const result = await updateUserEmail(user.id, stringField(formData.get("email")));

  return finish(result, he.profile.emailSaved);
}

/**
 * Saves the offline preference. The caller (profile UI) applies the device-local part
 * (service worker registration + IndexedDB snapshot) right after this resolves successfully.
 */
export async function setOfflineSyncAction(enabled: boolean): Promise<ProfileActionState> {
  const user = await requireUser();
  if (typeof enabled !== "boolean") {
    return { error: he.offline.settingFailed, message: null };
  }

  const result = await updateUserOfflineEnabled(user.id, enabled);
  return finish(
    result,
    enabled ? he.offline.enabledSaved : he.offline.disabledSaved,
  );
}

/**
 * Deletes the signed-in user's account data and marks the account inactive.
 *
 * Intentionally does NOT redirect or revalidate here: the browser must first remove its local
 * offline snapshot, then navigate to the login page with the deletion notice. Any server-side
 * navigation at this point could happen before that local cleanup.
 */
export async function deleteOwnAccountAction(): Promise<DeleteOwnAccountState> {
  const user = await requireUser();
  const result = await deleteOwnAccount(user.id);
  if (!result.ok) return { error: he.profile.deleteAccountFailed };
  return { error: null };
}

export async function changePasswordAction(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const user = await requireUser();
  const result = await changeUserPassword(user.id, {
    currentPassword: stringField(formData.get("currentPassword")),
    newPassword: stringField(formData.get("newPassword")),
  });

  if (!result.ok) {
    return {
      error:
        result.reason === "invalid"
          ? he.profile.passwordInvalid
          : failureMessage(result.reason),
      message: null,
    };
  }

  // The password change bumped the session version; re-issue this browser's cookie so the
  // user stays signed in while every other open session is revoked.
  await createSession(user.id);
  revalidatePath("/", "layout");
  return { error: null, message: he.profile.passwordSaved };
}

function finish(result: ProfileMutationResult, message: string): ProfileActionState {
  if (!result.ok) return { error: failureMessage(result.reason), message: null };
  revalidatePath("/", "layout");
  return { error: null, message };
}

function failureMessage(reason: ProfileFailure): string {
  switch (reason) {
    case "emailTaken":
      return he.profile.emailTaken;
    case "usernameTaken":
      return he.profile.usernameTaken;
    case "wrongPassword":
      return he.profile.wrongPassword;
    case "notFound":
    case "invalid":
    default:
      return he.profile.invalid;
  }
}

function stringField(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
