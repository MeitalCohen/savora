import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppMark } from "@/components/app-mark";
import { ClearOfflineDataOnMount } from "@/components/clear-offline-data";
import { LoginForm } from "@/components/login-form";
import { ThemeToggle } from "@/components/theme-toggle";
import { he } from "@/lib/i18n/he";
import { getCurrentUser } from "@/server/auth/current-user";
import { sanitizeNextPath } from "@/server/auth/redirect";

export const metadata: Metadata = { title: he.login.title };

type LoginSearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: LoginSearchParams }) {
  const { next, reset, accountDeleted } = await searchParams;
  const nextPath = sanitizeNextPath(nonEmptyString(next));
  const passwordWasReset = reset === "1";
  const accountWasDeleted = accountDeleted === "1";

  const user = await getCurrentUser();
  if (user) redirect(nextPath);

  const signupHref =
    nextPath === "/" ? "/signup" : `/signup?next=${encodeURIComponent(nextPath)}`;

  return (
    <main className="relative flex flex-1 flex-col px-4 py-8 sm:py-12">
      <ClearOfflineDataOnMount />
      <div className="absolute end-4 top-4 z-10 sm:end-6 sm:top-6">
        <ThemeToggle className="border border-line bg-surface" />
      </div>
      <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center">
        <div className="card grid w-full overflow-hidden lg:grid-cols-[1.1fr_0.9fr]">
          <section className="relative overflow-hidden border-b border-line bg-paper p-6 sm:p-8 lg:border-b-0 lg:border-e">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -end-20 -top-24 size-56 rounded-full bg-accent-soft opacity-70 blur-3xl"
            />

            <div className="relative flex h-full flex-col gap-6">
              <div className="flex items-center gap-3">
                <AppMark className="size-11 shrink-0 rounded-xl" />
                <span className="text-base font-semibold text-ink">{he.app.name}</span>
              </div>

              <div>
                <h1 className="text-2xl font-semibold text-ink sm:text-3xl">
                  {he.login.welcome.title}
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
                  {he.login.welcome.text}
                </p>
              </div>

              <ul className="flex flex-col gap-4">
                <Feature
                  icon={<FolderIcon />}
                  title={he.login.welcome.features.save.title}
                  text={he.login.welcome.features.save.text}
                />
                <Feature
                  icon={<SearchIcon />}
                  title={he.login.welcome.features.organize.title}
                  text={he.login.welcome.features.organize.text}
                />
                <Feature
                  icon={<ShareIcon />}
                  title={he.login.welcome.features.share.title}
                  text={he.login.welcome.features.share.text}
                />
              </ul>
            </div>
          </section>

          <section className="flex flex-col justify-center p-6 sm:p-8">
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-ink">{he.login.title}</h2>
              <p className="mt-1 text-sm text-muted">{he.login.subtitle}</p>
            </div>

            {accountWasDeleted ? (
              <p
                role="status"
                className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success"
              >
                {he.login.accountDeletedSuccess}
              </p>
            ) : null}

            {passwordWasReset ? (
              <p
                role="status"
                className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success"
              >
                {he.login.passwordResetSuccess}
              </p>
            ) : null}

            <LoginForm next={nextPath} />

            <p className="mt-5 text-center text-sm text-muted">
              {he.login.noAccount}{" "}
              <Link
                href={signupHref}
                className="font-medium text-accent underline underline-offset-2"
              >
                {he.login.signupLink}
              </Link>
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

function Feature({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted sm:text-sm">{text}</span>
      </span>
    </li>
  );
}

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function FolderIcon() {
  return (
    <svg {...iconProps} className="size-5">
      <path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 18.5H5A1.5 1.5 0 0 1 3.5 17V6.5Z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg {...iconProps} className="size-5">
      <circle cx="11" cy="11" r="5.5" />
      <path d="m15.2 15.2 4.3 4.3" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg {...iconProps} className="size-5">
      <circle cx="6.5" cy="12" r="2.5" />
      <circle cx="17.5" cy="6" r="2.5" />
      <circle cx="17.5" cy="18" r="2.5" />
      <path d="m8.7 10.8 6.6-3.6M8.7 13.2l6.6 3.6" />
    </svg>
  );
}

function nonEmptyString(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}
