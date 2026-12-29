import { he } from "@/lib/i18n/he";
import { createIssueReport } from "@/server/contact/service";
import { prisma } from "@/server/db";

import { emailSchema, usernameSchema } from "./schema";
import { isSignupEnabled } from "./signup-policy";

/**
 * When public signup is disabled, a visitor can ask the admin for an account instead. The
 * request is stored as a normal IssueReport (the same request center as "contact us"), with no
 * userId because the requester has no account yet. The email is included in the subject and body
 * so the admin has everything needed to decide.
 */
export type SignupApprovalRequestInput = {
  email: string;
  username?: string;
  note?: string;
  userAgent?: string | null;
};

export type SignupApprovalRequestFailure =
  | "invalidEmail"
  | "accountExists"
  | "signupOpen";

export type SignupApprovalRequestResult =
  | { ok: true; id: string }
  | { ok: false; reason: SignupApprovalRequestFailure };

const MAX_NOTE_LENGTH = 1_000;
const SIGNUP_REQUEST_SOURCE = "SIGNUP";
const SIGNUP_REQUEST_ERROR_CODE = "SIGNUP_DISABLED";

export async function createSignupApprovalRequest(
  input: SignupApprovalRequestInput,
): Promise<SignupApprovalRequestResult> {
  if (isSignupEnabled()) return { ok: false, reason: "signupOpen" };

  const parsedEmail = emailSchema.safeParse(input.email);
  if (!parsedEmail.success) return { ok: false, reason: "invalidEmail" };

  const email = parsedEmail.data;
  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existingUser) return { ok: false, reason: "accountExists" };

  const parsedUsername = usernameSchema.safeParse(input.username ?? "");
  const username = parsedUsername.success ? parsedUsername.data : "";
  const note = (input.note ?? "").trim().slice(0, MAX_NOTE_LENGTH);
  const subject = he.signup.approval.subject(email);

  // One open request per email keeps repeated clicks from flooding the admin request center.
  const openRequest = await prisma.issueReport.findFirst({
    where: {
      source: SIGNUP_REQUEST_SOURCE,
      status: { not: "RESOLVED" },
      subject,
    },
    select: { id: true },
  });
  if (openRequest) return { ok: true, id: openRequest.id };

  const created = await createIssueReport({
    userId: null,
    category: "OTHER",
    subject,
    message: he.signup.approval.message({ email, username, note }),
    source: SIGNUP_REQUEST_SOURCE,
    pageUrl: "/signup",
    errorCode: SIGNUP_REQUEST_ERROR_CODE,
    userAgent: input.userAgent?.slice(0, 500) ?? null,
  });

  return { ok: true, id: created.id };
}
