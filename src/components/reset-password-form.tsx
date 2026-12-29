"use client";

import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import { resetPasswordAction, type ResetPasswordState } from "@/server/auth/actions";

const initialState: ResetPasswordState = { error: null };

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(resetPasswordAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />

      <div>
        <label className="label" htmlFor="new-password">
          {he.resetPassword.newPassword}
        </label>
        <input
          id="new-password"
          name="password"
          type="password"
          className="field"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          required
          autoFocus
        />
        <p className="hint">{he.resetPassword.passwordHint}</p>
      </div>

      <div>
        <label className="label" htmlFor="confirm-password">
          {he.resetPassword.confirmPassword}
        </label>
        <input
          id="confirm-password"
          name="confirmPassword"
          type="password"
          className="field"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          required
        />
      </div>

      {state.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      <button type="submit" className="btn-primary w-full" disabled={pending}>
        {pending ? he.resetPassword.submitting : he.resetPassword.submit}
      </button>
    </form>
  );
}
