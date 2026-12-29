import type { Metadata } from "next";
import Link from "next/link";

import { AppMark } from "@/components/app-mark";
import { AuthShell } from "@/components/auth-shell";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { he } from "@/lib/i18n/he";
import { inspectPasswordResetToken } from "@/server/auth/password-reset";

export const metadata: Metadata = { title: he.resetPassword.title };

type ResetSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: ResetSearchParams;
}) {
  const { token } = await searchParams;
  const rawToken = nonEmptyString(token) ?? "";
  const status = rawToken ? await inspectPasswordResetToken(rawToken) : { valid: false };

  return (
    <AuthShell>
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <AppMark className="size-10 shrink-0" />
          <span className="text-base font-semibold text-ink">{he.app.name}</span>
        </div>
        <h1 className="mt-4 text-xl font-semibold text-ink">{he.resetPassword.title}</h1>
        <p className="mt-1 text-sm text-muted">{he.resetPassword.subtitle}</p>
      </div>

      {status.valid ? (
        <ResetPasswordForm token={rawToken} />
      ) : (
        <div className="flex flex-col gap-4">
          <p
            role="alert"
            className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger"
          >
            {he.resetPassword.invalid}
          </p>
          <Link href="/forgot-password" className="btn-primary w-full">
            {he.resetPassword.requestNew}
          </Link>
        </div>
      )}

      <p className="mt-5 text-center text-sm text-muted">
        <Link
          href="/login"
          className="font-medium text-accent underline-offset-2 hover:underline"
        >
          {he.resetPassword.backToLogin}
        </Link>
      </p>
    </AuthShell>
  );
}

function nonEmptyString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}
