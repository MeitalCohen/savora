"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import { requireUser } from "@/server/auth/current-user";

import { revokeOAuthConsent } from "./oauth";
import { createMcpToken, revokeMcpToken } from "./tokens";

const MAX_LABEL_LENGTH = 60;

export type CreateMcpTokenActionState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "created"; token: string; label: string; tokenPrefix: string };

/**
 * Creates a personal MCP token for the signed-in user and returns the plaintext once. The token
 * never enters the URL or a redirect; the client form keeps it in action state until the page
 * changes.
 */
export async function createMcpTokenAction(
  _previousState: CreateMcpTokenActionState,
  formData: FormData,
): Promise<CreateMcpTokenActionState> {
  const user = await requireUser();
  const rawLabel = stringField(formData.get("label")).trim();
  const label = rawLabel === "" ? he.mcp.defaultLabel : rawLabel;
  if (label.length > MAX_LABEL_LENGTH) {
    return { status: "error", message: he.mcp.labelTooLong };
  }

  try {
    const created = await createMcpToken(user.id, label);
    await logActivity({
      userId: user.id,
      action: "MCP_TOKEN_CREATED",
      targetType: "mcpToken",
      targetId: created.id,
      targetLabel: `${created.label} (${created.tokenPrefix}…)`,
    });
    revalidatePath("/settings/mcp");
    return {
      status: "created",
      token: created.token,
      label: created.label,
      tokenPrefix: created.tokenPrefix,
    };
  } catch (error) {
    console.error("[mcp] could not create token", error);
    return { status: "error", message: he.mcp.createFailed };
  }
}

export async function revokeMcpTokenAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const tokenId = stringField(formData.get("id")).trim();

  if (tokenId !== "") {
    const revoked = await revokeMcpToken(user.id, tokenId);
    if (revoked?.revokedNow) {
      await logActivity({
        userId: user.id,
        action: "MCP_TOKEN_REVOKED",
        targetType: "mcpToken",
        targetId: revoked.id,
        targetLabel: `${revoked.label} (${revoked.tokenPrefix}…)`,
      });
    }
  }

  revalidatePath("/settings/mcp");
  redirect("/settings/mcp");
}

export async function revokeOAuthConsentAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const clientId = stringField(formData.get("id")).trim();

  if (clientId !== "") {
    try {
      const result = await revokeOAuthConsent(user.id, clientId);
      if (result.revoked) {
        await logActivity({
          userId: user.id,
          action: "MCP_OAUTH_REVOKED",
          targetType: "oauthClient",
          targetId: clientId,
          targetLabel: result.clientName,
        });
      }
    } catch (error) {
      console.error("[mcp-oauth] could not revoke connected app", error);
    }
  }

  revalidatePath("/settings/mcp");
  redirect("/settings/mcp");
}

function stringField(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
