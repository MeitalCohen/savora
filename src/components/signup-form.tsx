"use client";

import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import { signupAction, type SignupState } from "@/server/auth/actions";

const initialState: SignupState = { error: null };

export function SignupForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState(signupAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}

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
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          required
        />
        <p className="hint">{he.signup.passwordHint}</p>
      </div>

      {state.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      <button type="submit" className="btn-primary w-full" disabled={pending}>
        {pending ? he.signup.submitting : he.signup.submit}
      </button>
    </form>
  );
}
