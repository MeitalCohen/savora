"use client";

import { useActionState, useEffect, useState } from "react";

import { he } from "@/lib/i18n/he";
import { signupAction, type SignupState } from "@/server/auth/actions";

import { PasswordInput } from "./password-input";
import { SignupApprovalDialog } from "./signup-approval-dialog";

const initialState: SignupState = { error: null };

export function SignupForm({ next, invite }: { next?: string; invite?: string }) {
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalKey, setApprovalKey] = useState(0);

  const [state, formAction, pending] = useActionState(
    async (previous: SignupState, formData: FormData) => {
      const result = await signupAction(previous, formData);
      if (result.approvalRequired) {
        // A fresh attempt remounts the dialog, clearing any previous "sent" / error state.
        setApprovalKey((key) => key + 1);
        setApprovalOpen(true);
      }
      return result;
    },
    initialState,
  );

  // Same as the login form: the MCP OAuth resume destination is one-shot and needs a real
  // browser navigation rather than a Next.js router request (which can repeat it).
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state.redirectTo]);

  return (
    <>
      <form action={formAction} className="flex flex-col gap-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {invite ? <input type="hidden" name="invite" value={invite} /> : null}

      <div>
        <label className="label" htmlFor="username">
          {he.signup.username}
        </label>
        <input
          id="username"
          name="username"
          className="field"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          minLength={2}
          maxLength={30}
          required
          autoFocus
        />
        <p className="hint">{he.signup.usernameHint}</p>
      </div>

      <div>
        <label className="label" htmlFor="email">
          {he.signup.email}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          className="field"
          dir="ltr"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </div>

      <div>
        <label className="label" htmlFor="password">
          {he.signup.password}
        </label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          required
        />
        <p className="hint">{he.signup.passwordHint}</p>
      </div>

      <div>
        <label className="label" htmlFor="confirm-password">
          {he.signup.confirmPassword}
        </label>
        <PasswordInput
          id="confirm-password"
          name="confirmPassword"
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

      {state.approvalRequired ? (
        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => setApprovalOpen(true)}
        >
          {he.signup.approval.title}
        </button>
      ) : null}

      <button type="submit" className="btn-primary w-full" disabled={pending}>
        {pending ? he.signup.submitting : he.signup.submit}
      </button>
      </form>

      <SignupApprovalDialog
        key={approvalKey}
        open={approvalOpen}
        email={state.email ?? ""}
        username={state.username ?? ""}
        onClose={() => setApprovalOpen(false)}
      />
    </>
  );
}
