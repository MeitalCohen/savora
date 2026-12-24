"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import { requireAdmin } from "@/server/auth/current-user";
import { revokeOAuthConsent } from "@/server/mcp/oauth";
import { revokeMcpTokenAsAdmin } from "@/server/mcp/tokens";

import {
  deleteUser,
  resetUserPassword,
  setUserDisabled,
  type AdminMutationFailure,
} from "./service";

export type AdminActionState = { error: string | null; message: string | null };

const resetPasswordSchema = z.object({
  userId: z.string().trim().min(1).max(200),
  password: z
    .string()
    .min(8, he.admin.users.passwordTooShort)
    .max(200, he.admin.users.passwordTooLong),
});

/** Password reset reports its outcome inline, so it returns state instead of redirecting. */
export async function resetUserPasswordAction(
  _previousState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdmin();

  const parsed = resetPasswordSchema.safeParse({
    userId: formData.get("userId"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? he.validation.genericError,
      message: null,
    };
  }

  const result = await resetUserPassword(admin.id, parsed.data.userId, parsed.data.password);
  if (!result.ok) return { error: failureMessage(result.reason), message: null };

  revalidateAdminPaths(parsed.data.userId);
  return { error: null, message: he.admin.users.passwordResetDone };
}

/** Disable or re-enable an account (`disabled=1` disables). */
export async function setUserDisabledAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = formData.get("id");
  if (typeof id !== "string" || id === "") redirect("/admin/users");

  const disabled = formData.get("disabled") === "1";
  const result = await setUserDisabled(admin.id, id, disabled);

  revalidateAdminPaths(id);
  if (!result.ok) redirect(`/admin/users/${id}?error=${result.reason}`);
  redirect(`/admin/users/${id}?updated=${disabled ? "disabled" : "enabled"}`);
}

export async function deleteUserAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = formData.get("id");
  if (typeof id !== "string" || id === "") redirect("/admin/users");

  const result = await deleteUser(admin.id, id);

  revalidateAdminPaths(id);
  if (!result.ok) redirect(`/admin/users/${id}?error=${result.reason}`);
  redirect("/admin/users?updated=deleted");
}

/** Admin revoke of one of a user's MCP tokens. Never exposes or logs the token itself. */
export async function revokeUserMcpTokenAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const tokenId = formData.get("id");
  if (typeof tokenId !== "string" || tokenId === "") redirect("/admin/users");

  const revoked = await revokeMcpTokenAsAdmin(tokenId);
  if (!revoked) redirect("/admin/users");

  if (revoked.revokedNow) {
    await logActivity({
      userId: admin.id,
      action: "MCP_TOKEN_REVOKED",
      targetType: "mcpToken",
      targetId: revoked.id,
      targetLabel: `${revoked.label} (${revoked.tokenPrefix}…)`,
      metadata: { ownerId: revoked.ownerId, byAdmin: true },
    });
  }

  revalidateAdminPaths(revoked.ownerId);
  redirect(`/admin/users/${revoked.ownerId}?updated=mcpTokenRevoked`);
}

/** Admin revoke of one connected OAuth app for a user. */
export async function revokeUserOAuthConsentAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const userId = formData.get("userId");
  const clientId = formData.get("id");
  if (
    typeof userId !== "string" ||
    userId === "" ||
    typeof clientId !== "string" ||
    clientId === ""
  ) {
    redirect("/admin/users");
  }

  try {
    const result = await revokeOAuthConsent(userId, clientId);
    if (result.revoked) {
      await logActivity({
        userId: admin.id,
        action: "MCP_OAUTH_REVOKED",
        targetType: "oauthClient",
        targetId: clientId,
        targetLabel: result.clientName,
        metadata: { ownerId: userId, byAdmin: true },
      });
    }
  } catch (error) {
    console.error("[mcp-oauth] admin could not revoke connected app", error);
  }

  revalidateAdminPaths(userId);
  redirect(`/admin/users/${userId}?updated=oauthConsentRevoked`);
}

function revalidateAdminPaths(userId: string): void {
  revalidatePath("/admin");
  revalidatePath("/admin/users");
  revalidatePath("/admin/activity");
  revalidatePath(`/admin/users/${userId}`);
}

function failureMessage(reason: AdminMutationFailure): string {
  switch (reason) {
    case "forbidden":
      return he.admin.users.error.forbidden;
    case "self":
      return he.admin.users.error.self;
    case "lastAdmin":
      return he.admin.users.error.lastAdmin;
    case "notFound":
    default:
      return he.admin.users.error.notFound;
  }
}
