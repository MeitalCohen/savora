import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppMark } from "@/components/app-mark";
import { AuthShell } from "@/components/auth-shell";
import { SignupForm } from "@/components/signup-form";
import { he } from "@/lib/i18n/he";
import { getCurrentUser } from "@/server/auth/current-user";
import { inspectInvite } from "@/server/auth/invites";
import { sanitizeNextPath } from "@/server/auth/redirect";
import { isSignupEnabled } from "@/server/auth/signup-policy";

export const metadata: Metadata = { title: he.signup.title };

type SignupSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SignupPage({ searchParams }: { searchParams: SignupSearchParams }) {
  const { next, invite } = await searchParams;
  const nextPath = sanitizeNextPath(nonEmptyString(next));
  const inviteToken = nonEmptyString(invite)?.trim() || null;

  const user = await getCurrentUser();
  if (user) redirect(nextPath);

  const loginHref =
    nextPath === "/" ? "/login" : `/login?next=${encodeURIComponent(nextPath)}`;
  const signupEnabled = isSignupEnabled();
  const inviteCheck = inviteToken ? await inspectInvite(inviteToken) : null;
  const inviteValid = inviteCheck?.valid ?? false;
  // A valid invite is the only way in while public signup is closed. When signup is open the
  // form works with or without one.
  const canSignUp = signupEnabled || inviteValid;
  const inviteRejected = inviteToken !== null && !inviteValid;

  return (
    <AuthShell>
      <div className="mb-6">
        <div className="flex items-center gap-3">
          <AppMark className="size-10 shrink-0" />
          <span className="text-base font-semibold text-ink">{he.app.name}</span>
        </div>
        <h1 className="mt-4 text-xl font-semibold text-ink">{he.signup.title}</h1>
        <p className="mt-1 text-sm text-muted">{he.signup.subtitle}</p>
      </div>
      {inviteValid ? (
        <p
          role="status"
          className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success"
        >
          {he.signup.invite.accepted}
        </p>
      ) : null}
      {!canSignUp ? (
        <p
          role="status"
          className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning"
        >
          {inviteRejected ? he.signup.invite.invalid : he.signup.disabled}
        </p>
      ) : null}
      <SignupForm next={nextPath} invite={inviteValid ? (inviteToken ?? undefined) : undefined} />
      <p className="mt-5 text-center text-sm text-muted">
        {he.signup.haveAccount}{" "}
        <Link
          href={loginHref}
          className="font-medium text-accent underline-offset-2 hover:underline"
        >
          {he.signup.loginLink}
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
