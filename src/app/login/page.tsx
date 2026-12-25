import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/login-form";
import { he } from "@/lib/i18n/he";
import { getCurrentUser } from "@/server/auth/current-user";
import { sanitizeNextPath } from "@/server/auth/redirect";
import { isSignupEnabled } from "@/server/auth/signup-policy";

export const metadata: Metadata = { title: he.login.title };

type LoginSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  const { next } = await searchParams;
  const nextPath = sanitizeNextPath(nonEmptyString(next));

  const user = await getCurrentUser();
  if (user) redirect(nextPath);

  const signupHref =
    nextPath === "/" ? "/signup" : `/signup?next=${encodeURIComponent(nextPath)}`;
  const signupEnabled = isSignupEnabled();

  return (
    <div className="flex flex-1 flex-col px-4">
      <div className="flex flex-1 items-center justify-center pb-12">
        <div className="card w-full max-w-md p-6">
          <div className="mb-6">
            <p className="text-sm font-medium text-accent">{he.app.name}</p>
            <h1 className="mt-1 text-xl font-semibold text-ink">{he.login.title}</h1>
            <p className="mt-1 text-sm text-muted">{he.login.subtitle}</p>
          </div>
          <LoginForm next={nextPath} />
          {signupEnabled ? (
            <p className="mt-5 text-center text-sm text-muted">
              {he.login.noAccount}{" "}
              <Link
                href={signupHref}
                className="font-medium text-accent underline-offset-2 hover:underline"
              >
                {he.login.signupLink}
              </Link>
            </p>
          ) : null}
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
