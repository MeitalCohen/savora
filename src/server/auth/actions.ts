"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";

import { authenticate } from "./authenticate";
import { getCurrentUser } from "./current-user";
import { requestPasswordReset, resetPassword } from "./password-reset";
import { registerUser } from "./register";
import { isOAuthResumePath, sanitizeNextPath } from "./redirect";
import { emailSchema } from "./schema";
import { createSession, destroySession } from "./session";
import { createSignupApprovalRequest } from "./signup-request";
import { isSignupEnabled } from "./signup-policy";

export type LoginState = {
  error: string | null;
  /**
   * When set, the client must perform a full browser navigation to this path. Used for the
   * one-shot MCP OAuth resume URL, which must not be requested more than once.
   */
  redirectTo?: string;
};
export type SignupState = {
  error: string | null;
  redirectTo?: string;
  /** Set when signup is closed so the form can open the admin-approval request dialog. */
  approvalRequired?: boolean;
  email?: string;
  username?: string;
};
export type SignupApprovalState = { error: string | null; sent: boolean };
export type ForgotPasswordState = { error: string | null; sent: boolean };
export type ResetPasswordState = { error: string | null };

export async function loginAction(
  _previousState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = emailSchema.safeParse(formData.get("email"));
  if (!email.success) return { error: he.login.emailInvalid };

  const password = formData.get("password");
  if (typeof password !== "string" || password.length === 0 || password.length > 200) {
    return { error: he.login.invalid };
  }

  const result = await authenticate(email.data, password);

  if (!result.ok) {
    return {
      error:
        result.reason === "rateLimited"
          ? he.login.rateLimited
          : result.reason === "disabled"
            ? he.login.disabled
            : he.login.invalid,
    };
  }

  await createSession(result.userId);
  // Return to the deep link the user originally opened (e.g. a recipe from the Savi bot).
  const next = sanitizeNextPath(formData.get("next"));
  if (isOAuthResumePath(next)) return { error: null, redirectTo: next };
  redirect(next);
}

/**
 * "Forgot password" request. The success state is intentionally identical for known and unknown
 * addresses so the form cannot be used to discover which emails have accounts.
 */
export async function forgotPasswordAction(
  _previousState: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const email = emailSchema.safeParse(formData.get("email"));
  if (!email.success) return { error: he.forgotPassword.emailInvalid, sent: false };

  try {
    const result = await requestPasswordReset(email.data);
    if (!result.ok) {
      return {
        error:
          result.reason === "rateLimited"
            ? he.forgotPassword.rateLimited
            : he.forgotPassword.emailInvalid,
        sent: false,
      };
    }
    return { error: null, sent: true };
  } catch (error) {
    console.error("[password-reset] could not process the request", error);
    return { error: he.forgotPassword.failed, sent: false };
  }
}

/** Completes a reset from the emailed link, then sends the user to the login page. */
export async function resetPasswordAction(
  _previousState: ResetPasswordState,
  formData: FormData,
): Promise<ResetPasswordState> {
  const token = stringField(formData.get("token")).trim();
  if (token === "") return { error: he.resetPassword.invalid };

  const password = stringField(formData.get("password"));
  const confirmation = stringField(formData.get("confirmPassword"));
  if (password !== confirmation) return { error: he.resetPassword.mismatch };

  const result = await resetPassword(token, password);
  if (!result.ok) {
    return {
      error:
        result.reason === "invalidPassword" ? he.resetPassword.weak : he.resetPassword.invalid,
    };
  }

  redirect("/login?reset=1");
}

export async function signupAction(
  _previousState: SignupState,
  formData: FormData,
): Promise<SignupState> {
  const email = stringField(formData.get("email")).trim().slice(0, 254);
  const username = stringField(formData.get("username")).trim().slice(0, 30);
  const inviteToken = stringField(formData.get("invite")).trim();

  // Closed signup without an invitation keeps the existing flow: return a disabled error so
  // the form offers the admin-approval request dialog.
  if (!isSignupEnabled() && inviteToken === "") {
    return { error: he.signup.disabled, approvalRequired: true, email, username };
  }

  const password = stringField(formData.get("password"));
  const confirmation = stringField(formData.get("confirmPassword"));
  if (password !== confirmation) {
    return { error: he.signup.passwordMismatch, email, username };
  }

  const result = await registerUser({
    email: stringField(formData.get("email")),
    username: stringField(formData.get("username")),
    password,
    inviteToken,
  });

  if (!result.ok) {
    if (result.reason === "inviteRequired" || result.reason === "inviteInvalid") {
      return {
        error:
          result.reason === "inviteInvalid" ? he.signup.invite.invalid : he.signup.disabled,
        approvalRequired: true,
        email,
        username,
      };
    }
    return {
      error:
        result.reason === "emailTaken"
          ? he.signup.emailTaken
          : result.reason === "usernameTaken"
            ? he.signup.usernameTaken
            : he.signup.invalid,
      email,
      username,
    };
  }

  await createSession(result.userId);
  const next = sanitizeNextPath(formData.get("next"));
  if (isOAuthResumePath(next)) return { error: null, redirectTo: next };
  redirect(next);
}

/**
 * Public (unauthenticated) request for an account while `SIGNUP_ENABLED=false`. It creates the
 * same kind of ticket the contact form creates, with the email in the subject/message so the
 * admin can follow up. The account itself is still never created here.
 */
export async function requestSignupApprovalAction(
  _previousState: SignupApprovalState,
  formData: FormData,
): Promise<SignupApprovalState> {
  try {
    const userAgent = (await headers()).get("user-agent")?.slice(0, 500) ?? null;
    const result = await createSignupApprovalRequest({
      email: stringField(formData.get("email")),
      username: stringField(formData.get("username")),
      note: stringField(formData.get("note")),
      userAgent,
    });

    if (!result.ok) {
      return {
        error:
          result.reason === "invalidEmail"
            ? he.signup.approval.emailInvalid
            : result.reason === "accountExists"
              ? he.signup.approval.accountExists
              : he.signup.approval.signupOpen,
        sent: false,
      };
    }

    return { error: null, sent: true };
  } catch (error) {
    console.error("[signup] could not create approval request", error);
    return { error: he.signup.approval.failed, sent: false };
  }
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) await logActivity({ userId: user.id, action: "LOGOUT" });
  await destroySession();
  redirect("/login");
}

function stringField(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value : "";
}
