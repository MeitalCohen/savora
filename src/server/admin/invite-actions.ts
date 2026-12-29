"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { he } from "@/lib/i18n/he";
import { requireAdmin } from "@/server/auth/current-user";
import {
  createInvite,
  MAX_INVITE_TTL_DAYS,
  MIN_INVITE_TTL_DAYS,
  revokeInvite,
} from "@/server/auth/invites";

export type CreateInviteActionState = {
  error: string | null;
  /** Path only: the client prepends the origin the admin is currently using. */
  created: {
    path: string;
    note: string | null;
    expiresAt: string;
  } | null;
};

const createInviteSchema = z.object({
  note: z.string().trim().max(120).optional().default(""),
  expiresInDays: z.coerce
    .number()
    .int()
    .min(MIN_INVITE_TTL_DAYS)
    .max(MAX_INVITE_TTL_DAYS),
});

/**
 * Creates a single-use invitation and returns the link. The plaintext token is only ever returned
 * here; the database stores its hash. The admin must copy the link now — the list cannot show it
 * again later.
 */
export async function createInviteAction(
  _previousState: CreateInviteActionState,
  formData: FormData,
): Promise<CreateInviteActionState> {
  const admin = await requireAdmin();

  const parsed = createInviteSchema.safeParse({
    note: formData.get("note") ?? "",
    expiresInDays: formData.get("expiresInDays"),
  });
  if (!parsed.success) {
    return { error: he.admin.invites.error.invalid, created: null };
  }

  const result = await createInvite(admin.id, parsed.data);
  if (!result.ok) {
    return {
      error: result.reason === "forbidden" ? he.admin.invites.error.forbidden : he.admin.invites.error.invalid,
      created: null,
    };
  }

  revalidatePath("/admin/invites");
  return {
    error: null,
    created: {
      path: `/signup?invite=${encodeURIComponent(result.token)}`,
      note: result.note,
      expiresAt: result.expiresAt.toISOString(),
    },
  };
}

export async function revokeInviteAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = formData.get("id");
  if (typeof id !== "string" || id === "") redirect("/admin/invites");

  const result = await revokeInvite(admin.id, id);
  revalidatePath("/admin/invites");
  if (!result.ok) redirect(`/admin/invites?error=${result.reason}`);
  redirect("/admin/invites?updated=revoked");
}
