import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppMark } from "@/components/app-mark";
import { AuthShell } from "@/components/auth-shell";
import { ForgotPasswordForm } from "@/components/forgot-password-form";
import { he } from "@/lib/i18n/he";
import { getCurrentUser } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.forgotPassword.title };

export default async function ForgotPasswordPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <AuthShell>
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <AppMark className="size-10 shrink-0" />
          <span className="text-base font-semibold text-ink">{he.app.name}</span>
        </div>
        <h1 className="mt-4 text-xl font-semibold text-ink">{he.forgotPassword.title}</h1>
        <p className="mt-1 text-sm text-muted">{he.forgotPassword.subtitle}</p>
      </div>

      <ForgotPasswordForm />

      <p className="mt-5 text-center text-sm text-muted">
        <Link
          href="/login"
          className="font-medium text-accent underline-offset-2 hover:underline"
        >
          {he.forgotPassword.backToLogin}
        </Link>
      </p>
    </AuthShell>
  );
}
