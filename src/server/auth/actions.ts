"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { he } from "@/lib/i18n/he";

import { authenticate } from "./authenticate";
import { createSession, destroySession } from "./session";

export type LoginState = { error: string | null };

const loginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});

export async function loginAction(
  _previousState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });

  if (!parsed.success) return { error: he.login.invalid };

  const result = await authenticate(parsed.data.username, parsed.data.password);

  if (!result.ok) {
    return { error: result.reason === "rateLimited" ? he.login.rateLimited : he.login.invalid };
  }

  await createSession(result.userId);
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}
