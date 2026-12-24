"use client";

import { useActionState } from "react";

import { AVATAR_OPTIONS } from "@/lib/avatar";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import {
  changePasswordAction,
  updateAvatarAction,
  updateEmailAction,
  updateProfileDetailsAction,
  type ProfileActionState,
} from "@/server/auth/profile-actions";

const initialState: ProfileActionState = { error: null, message: null };

export function ProfileAvatarForm({ avatar }: { avatar: string | null }) {
  const [state, formAction, pending] = useActionState(updateAvatarAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">{he.profile.avatarTitle}</legend>
        <div className="flex flex-wrap gap-2">
          <label className="cursor-pointer">
            <input
              type="radio"
              name="avatar"
              value=""
              defaultChecked={avatar === null}
              className="peer sr-only"
              aria-label={he.profile.avatarNone}
            />
            <span className="flex size-11 items-center justify-center rounded-full border border-line bg-paper text-xs font-medium text-muted peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
              אות
            </span>
          </label>
          {AVATAR_OPTIONS.map((option) => (
            <label key={option} className="cursor-pointer">
              <input
                type="radio"
                name="avatar"
                value={option}
                defaultChecked={avatar === option}
                className="peer sr-only"
                aria-label={option}
              />
              <span className="flex size-11 items-center justify-center rounded-full border border-line bg-paper text-xl peer-checked:border-accent peer-checked:bg-accent-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                {option}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <ActionFeedback state={state} />

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.profile.saving : he.profile.avatarSave}
        </button>
      </div>
    </form>
  );
}

export function ProfileDetailsForm({
  username,
  displayName,
}: {
  username: string;
  displayName: string;
}) {
  const [state, formAction, pending] = useActionState(updateProfileDetailsAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div>
        <label className="label" htmlFor="profile-username">
          {he.profile.username}
        </label>
        <input
          id="profile-username"
          name="username"
          className="field"
          defaultValue={username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          minLength={2}
          maxLength={30}
          required
        />
        <p className="hint">{he.profile.usernameHint}</p>
      </div>

      <div>
        <label className="label" htmlFor="profile-display-name">
          {he.profile.displayName}
        </label>
        <input
          id="profile-display-name"
          name="displayName"
          className="field"
          defaultValue={displayName}
          autoComplete="name"
          maxLength={60}
          required
        />
      </div>

      <ActionFeedback state={state} />

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.profile.saving : he.profile.detailsSave}
        </button>
      </div>
    </form>
  );
}

export function ProfileEmailForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState(updateEmailAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div>
        <label className="label" htmlFor="profile-email">
          {he.profile.email}
        </label>
        <input
          id="profile-email"
          name="email"
          type="email"
          className="field"
          dir="ltr"
          defaultValue={email}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <p className="hint">{he.profile.emailHint}</p>
      </div>

      <ActionFeedback state={state} />

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.profile.saving : he.profile.emailSave}
        </button>
      </div>
    </form>
  );
}

export function ProfilePasswordForm() {
  const [state, formAction, pending] = useActionState(changePasswordAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div>
        <label className="label" htmlFor="profile-current-password">
          {he.profile.currentPassword}
        </label>
        <input
          id="profile-current-password"
          name="currentPassword"
          type="password"
          className="field"
          autoComplete="current-password"
          required
        />
      </div>

      <div>
        <label className="label" htmlFor="profile-new-password">
          {he.profile.newPassword}
        </label>
        <input
          id="profile-new-password"
          name="newPassword"
          type="password"
          className="field"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          required
        />
        <p className="hint">{he.profile.passwordHint}</p>
      </div>

      <ActionFeedback state={state} />

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.profile.saving : he.profile.passwordSave}
        </button>
      </div>
    </form>
  );
}

/**
 * Light/dark picker for the theme used across the app. The active state is drawn purely with
 * `dark:` CSS (no React state), so it always matches the theme class already applied before paint.
 */
export function ProfileThemeForm() {
  function setTheme(mode: "light" | "dark") {
    const root = document.documentElement;
    const dark = mode === "dark";
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
    try {
      localStorage.setItem("savora-theme", mode);
    } catch {
      // Storage can be unavailable (private mode); the choice still applies to this page.
    }
  }

  return (
    <div
      role="group"
      aria-label={he.profile.themeTitle}
      className="grid w-full max-w-md grid-cols-2 gap-2"
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        title={he.theme.light}
        className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-transparent bg-accent px-4 text-sm font-medium text-on-accent transition-colors dark:border-line dark:bg-surface dark:text-muted"
      >
        <SunIcon className="size-5" />
        {he.theme.light}
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        title={he.theme.dark}
        className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium text-muted transition-colors dark:border-transparent dark:bg-accent dark:text-on-accent"
      >
        <MoonIcon className="size-5" />
        {he.theme.dark}
      </button>
    </div>
  );
}

function SunIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
    </svg>
  );
}

function MoonIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      <path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5a8.6 8.6 0 1 0 10.7 10.7Z" />
    </svg>
  );
}

function ActionFeedback({ state }: { state: ProfileActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className={cn("chip w-fit bg-success-soft text-success")}>
        {state.message}
      </p>
    );
  }
  return null;
}
