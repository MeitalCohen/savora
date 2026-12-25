"use server";

import { redirect } from "next/navigation";

import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";

import { authenticate } from "./authenticate";
import { getCurrentUser } from "./current-user";
import { registerUser } from "./register";
import { sanitizeNextPath } from "./redirect";
import { emailSchema } from "./schema";
import { createSession, destroySession } from "./session";
import { isSignupEnabled } from "./signup-policy";

export type LoginState = { error: string | null };
export type SignupState = { error: string | null };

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
  redirect(sanitizeNextPath(formData.get("next")));
}

export async function signupAction(
  _previousState: SignupState,
  formData: FormData,
): Promise<SignupState> {
  if (!isSignupEnabled()) return { error: he.signup.disabled };

  const result = await registerUser({
    email: stringField(formData.get("email")),
    username: stringField(formData.get("username")),
    password: stringField(formData.get("password")),
  });

  if (!result.ok) {
    return {
      error:
        result.reason === "emailTaken"
          ? he.signup.emailTaken
          : result.reason === "usernameTaken"
            ? he.signup.usernameTaken
            : he.signup.invalid,
    };
  }

  await createSession(result.userId);
  redirect(sanitizeNextPath(formData.get("next")));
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
