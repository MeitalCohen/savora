"use client";

import { useActionState, useEffect } from "react";

import { he } from "@/lib/i18n/he";
import { loginAction, type LoginState } from "@/server/auth/actions";

const initialState: LoginState = { error: null };

export function LoginForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState(loginAction, initialState);

  // A one-shot server destination (e.g. the MCP OAuth resume URL) must be loaded with a real
  // browser request, not with Next.js's router which may request it more than once.
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state.redirectTo]);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div>
        <label className="label" htmlFor="email">
          {he.login.email}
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
          autoFocus
        />
      </div>

      <div>
        <label className="label" htmlFor="password">
          {he.login.password}
        </label>
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          autoComplete="current-password"
          required
        />
      </div>

      {state.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      <button
        type="submit"
        className="btn-primary w-full"
        disabled={pending || Boolean(state.redirectTo)}
      >
        {pending ? he.login.submitting : he.login.submit}
      </button>
    </form>
  );
}
