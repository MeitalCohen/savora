"use client";

import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import { resetUserPasswordAction, type AdminActionState } from "@/server/admin/actions";

const initialState: AdminActionState = { error: null, message: null };

export function ResetPasswordForm({ userId }: { userId: string }) {
  const [state, formAction, pending] = useActionState(resetUserPasswordAction, initialState);
  const inputId = `admin-new-password-${userId}`;

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="userId" value={userId} />

      <div>
        <label className="label" htmlFor={inputId}>
          {he.admin.users.newPassword}
        </label>
        <input
          id={inputId}
          name="password"
          type="password"
          className="field"
          minLength={8}
          maxLength={200}
          autoComplete="new-password"
          required
        />
        <p className="hint">{he.admin.users.passwordHint}</p>
      </div>

      {state.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      {state.message ? (
        <p role="status" className="chip w-fit bg-success-soft text-success">
          {state.message}
        </p>
      ) : null}

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.admin.users.resettingPassword : he.admin.users.resetPassword}
        </button>
      </div>
    </form>
  );
}
