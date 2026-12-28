import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppMark } from "@/components/app-mark";
import { SignupForm } from "@/components/signup-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { he } from "@/lib/i18n/he";
import { getCurrentUser } from "@/server/auth/current-user";
import { sanitizeNextPath } from "@/server/auth/redirect";
import { isSignupEnabled } from "@/server/auth/signup-policy";

export const metadata: Metadata = { title: he.signup.title };

type SignupSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SignupPage({ searchParams }: { searchParams: SignupSearchParams }) {
  const { next } = await searchParams;
  const nextPath = sanitizeNextPath(nonEmptyString(next));

  const user = await getCurrentUser();
  if (user) redirect(nextPath);

  const loginHref =
    nextPath === "/" ? "/login" : `/login?next=${encodeURIComponent(nextPath)}`;

  if (!isSignupEnabled()) {
    return (
      <AuthShell>
        <div className="mb-6">
          <div className="flex items-center gap-3">
            <AppMark className="size-10 shrink-0" />
            <span className="text-base font-semibold text-ink">{he.app.name}</span>
          </div>
          <h1 className="mt-4 text-xl font-semibold text-ink">{he.signup.title}</h1>
        </div>
        <p className="text-sm text-muted">{he.signup.disabled}</p>
        <p className="mt-5 text-center text-sm text-muted">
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
      <SignupForm next={nextPath} />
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

/** Centered auth card with the light/dark switch in the corner. */
function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex flex-1 flex-col px-4 py-8 sm:py-12">
      <div className="absolute end-4 top-4 z-10 sm:end-6 sm:top-6">
        <ThemeToggle className="border border-line bg-surface" />
      </div>
      <div className="flex flex-1 items-center justify-center pb-12">
        <div className="card w-full max-w-md p-6">{children}</div>
      </div>
    </main>
  );
}

function nonEmptyString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}
