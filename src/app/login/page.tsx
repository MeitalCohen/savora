import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/login-form";
import { he } from "@/lib/i18n/he";
import { getCurrentUser } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.login.title };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="card w-full max-w-md p-6">
        <div className="mb-6">
          <p className="text-sm font-medium text-accent">{he.app.name}</p>
          <h1 className="mt-1 text-xl font-semibold text-ink">{he.login.title}</h1>
          <p className="mt-1 text-sm text-muted">{he.login.subtitle}</p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
