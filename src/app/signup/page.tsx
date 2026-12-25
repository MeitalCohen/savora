import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SignupForm } from "@/components/signup-form";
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
      <div className="flex flex-1 flex-col px-4">
        <div className="flex flex-1 items-center justify-center pb-12">
          <div className="card w-full max-w-md p-6">
            <div className="mb-6">
              <p className="text-sm font-medium text-accent">{he.app.name}</p>
              <h1 className="mt-1 text-xl font-semibold text-ink">{he.signup.title}</h1>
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
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col px-4">
      <div className="flex flex-1 items-center justify-center pb-12">
        <div className="card w-full max-w-md p-6">
          <div className="mb-6">
            <p className="text-sm font-medium text-accent">{he.app.name}</p>
            <h1 className="mt-1 text-xl font-semibold text-ink">{he.signup.title}</h1>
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
        </div>
      </div>
    </div>
  );
}

function nonEmptyString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}
