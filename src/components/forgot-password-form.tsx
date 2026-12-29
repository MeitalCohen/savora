"use client";

import Link from "next/link";
import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import { forgotPasswordAction, type ForgotPasswordState } from "@/server/auth/actions";

const initialState: ForgotPasswordState = { error: null, sent: false };

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState(forgotPasswordAction, initialState);

  if (state.sent) {
    return (
      <div className="flex flex-col gap-4">
        <p
          role="status"
          className="rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success"
        >
          {he.forgotPassword.sent}
        </p>
        <Link href="/login" className="btn-primary w-full">
          {he.forgotPassword.backToLogin}
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div>
        <label className="label" htmlFor="forgot-email">
          {he.forgotPassword.email}
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          className="field"
          dir="ltr"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          autoFocus
        />
      </div>

      {state.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      <button type="submit" className="btn-primary w-full" disabled={pending}>
        {pending ? he.forgotPassword.submitting : he.forgotPassword.submit}
      </button>
    </form>
  );
}
