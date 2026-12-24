"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { he } from "@/lib/i18n/he";
import { requireAdmin, requireUser } from "@/server/auth/current-user";

import {
  issueReportFormSchema,
  issueReportNoteSchema,
  issueReportReplySchema,
  issueReportStatusSchema,
} from "./schema";
import {
  addIssueReportMessage,
  createIssueReport,
  saveIssueReportNote,
  updateIssueReportStatus,
} from "./service";

/**
 * Server Actions for the contact form, the user's report conversation, and the admin request
 * center.
 *
 * Every action re-checks authorization itself: the contact form and reply actions are reachable
 * by direct POST too, and the admin actions must never rely on the UI hiding the buttons.
 */

export type IssueReportFormState = { error: string | null } | null;
export type IssueReportReplyState = { error: string | null; okAt: number | null } | null;

/** Submits one "report an issue / contact us" request and opens its conversation. */
export async function submitIssueReportAction(
  _previousState: IssueReportFormState,
  formData: FormData,
): Promise<IssueReportFormState> {
  const user = await requireUser();

  const parsed = issueReportFormSchema.safeParse({
    category: formData.get("category") ?? "OTHER",
    subject: formData.get("subject") ?? "",
    message: formData.get("message") ?? "",
    source: formData.get("source") ?? "MANUAL",
    pageUrl: formData.get("pageUrl") ?? "",
    errorCode: formData.get("errorCode") ?? "",
    errorMessage: formData.get("errorMessage") ?? "",
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? he.contact.genericError,
    };
  }

  const userAgent = (await headers()).get("user-agent")?.slice(0, 500) ?? null;

  const created = await createIssueReport({
    userId: user.id,
    ...parsed.data,
    userAgent,
  });

  revalidatePath("/contact");
  revalidatePath("/admin/requests");
  revalidatePath("/admin");

  redirect(`/contact/${created.id}`);
}

/** The reporter replies in their own report conversation. */
export async function replyToIssueReportAsUserAction(
  _previousState: IssueReportReplyState,
  formData: FormData,
): Promise<IssueReportReplyState> {
  const user = await requireUser();

  const parsed = issueReportReplySchema.safeParse({
    id: formData.get("id"),
    body: formData.get("body") ?? "",
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? he.contact.replyRequired,
      okAt: null,
    };
  }

  const result = await addIssueReportMessage({
    reportId: parsed.data.id,
    actorId: user.id,
    actorRole: "USER",
    body: parsed.data.body,
  });
  if (!result.ok) return { error: he.contact.replyFailed, okAt: null };

  revalidatePath(`/contact/${parsed.data.id}`);
  revalidatePath("/contact");
  revalidatePath("/admin/requests");
  revalidatePath("/admin");
  revalidatePath("/admin/activity");

  return { error: null, okAt: Date.now() };
}

/** Admin replies in the report conversation from the request center. */
export async function replyToIssueReportAsAdminAction(
  _previousState: IssueReportReplyState,
  formData: FormData,
): Promise<IssueReportReplyState> {
  const admin = await requireAdmin();

  const parsed = issueReportReplySchema.safeParse({
    id: formData.get("id"),
    body: formData.get("body") ?? "",
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? he.contact.replyRequired,
      okAt: null,
    };
  }

  const result = await addIssueReportMessage({
    reportId: parsed.data.id,
    actorId: admin.id,
    actorRole: "ADMIN",
    body: parsed.data.body,
  });
  if (!result.ok) return { error: he.contact.replyFailed, okAt: null };

  revalidatePath(`/contact/${parsed.data.id}`);
  revalidatePath("/admin/requests");
  revalidatePath("/admin");
  revalidatePath("/admin/activity");

  return { error: null, okAt: Date.now() };
}

/** Admin: move a request to another status (start handling / resolve / reopen). */
export async function updateIssueReportStatusAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();

  const parsed = issueReportStatusSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("status"),
  });
  if (!parsed.success) return;

  await updateIssueReportStatus(admin.id, parsed.data.id, parsed.data.status);

  revalidateAdminPaths();
}

/** Admin: save or clear the internal note on a request. */
export async function saveIssueReportNoteAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();

  const parsed = issueReportNoteSchema.safeParse({
    id: formData.get("id"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return;

  await saveIssueReportNote(admin.id, parsed.data.id, parsed.data.note);

  revalidateAdminPaths();
}

function revalidateAdminPaths(): void {
  revalidatePath("/admin");
  revalidatePath("/admin/requests");
  revalidatePath("/admin/activity");
}
