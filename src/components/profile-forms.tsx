"use client";

import { useActionState, useEffect, useState, useSyncExternalStore } from "react";

import { PasswordInput } from "@/components/password-input";
import { AVATAR_OPTIONS } from "@/lib/avatar";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import {
  clearOfflineData,
  onOfflineUpdated,
  prepareOfflineOnDevice,
  readLocalOfflineStatus,
  supportsOfflineReading,
  type LocalOfflineStatus,
} from "@/lib/offline/client";
import { applyTheme } from "@/lib/theme";
import {
  changePasswordAction,
  setOfflineSyncAction,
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
        <PasswordInput
          id="profile-current-password"
          name="currentPassword"
          autoComplete="current-password"
          required
        />
      </div>

      <div>
        <label className="label" htmlFor="profile-new-password">
          {he.profile.newPassword}
        </label>
        <PasswordInput
          id="profile-new-password"
          name="newPassword"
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

const subscribeToSupport = () => () => {};
const getSupportedSnapshot = () => supportsOfflineReading();
const getServerSupportedSnapshot = () => true;

/**
 * Offline-saving profile setting. The server stores the enabled flag; enabling also registers
 * the service worker and downloads the recipe snapshot into IndexedDB on this device.
 */
export function ProfileOfflineForm({ enabled }: { enabled: boolean }) {
  const [busy, setBusy] = useState<"enable" | "disable" | "sync" | null>(null);
  const [feedback, setFeedback] = useState<ProfileActionState>(initialState);
  const [status, setStatus] = useState<LocalOfflineStatus | null>(null);
  const supported = useSyncExternalStore(
    subscribeToSupport,
    getSupportedSnapshot,
    getServerSupportedSnapshot,
  );

  useEffect(() => {
    let active = true;
    const loadStatus = async () => {
      const next = await readLocalOfflineStatus();
      if (active) setStatus(next);
    };

    void loadStatus();
    const stopListening = onOfflineUpdated(() => {
      void loadStatus();
    });
    return () => {
      active = false;
      stopListening();
    };
  }, []);

  async function handleToggle(next: boolean) {
    if (busy !== null) return;
    if (next && !supportsOfflineReading()) {
      setFeedback({ error: he.offline.unsupported, message: null });
      return;
    }
    setFeedback(initialState);
    setBusy(next ? "enable" : "disable");

    try {
      const result = await setOfflineSyncAction(next);
      if (result.error) {
        setFeedback(result);
        return;
      }

      try {
        if (next) {
          await prepareOfflineOnDevice();
        } else {
          await clearOfflineData();
        }
        setFeedback(result);
      } catch {
        setFeedback({
          error: next ? he.offline.localFailed : he.offline.clearLocalFailed,
          message: null,
        });
      }
    } catch {
      setFeedback({ error: he.offline.settingFailed, message: null });
    } finally {
      setBusy(null);
    }
  }

  async function handleSyncNow() {
    if (busy !== null) return;
    setFeedback(initialState);
    setBusy("sync");
    try {
      await prepareOfflineOnDevice();
      setFeedback({ error: null, message: he.offline.synced });
    } catch {
      setFeedback({ error: he.offline.syncFailed, message: null });
    } finally {
      setBusy(null);
    }
  }

  const busyLabel =
    busy === "enable"
      ? he.offline.turningOn
      : busy === "disable"
        ? he.offline.turningOff
        : busy === "sync"
          ? he.offline.syncing
          : null;

  return (
    <div className="flex flex-col gap-3">
      <label className="flex cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={enabled}
          disabled={busy !== null}
          onChange={(event) => void handleToggle(event.target.checked)}
          aria-label={he.offline.toggleLabel}
        />
        <span className="flex h-6 w-11 shrink-0 items-center justify-start rounded-full bg-line p-0.5 transition-colors peer-checked:justify-end peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-disabled:opacity-60">
          <span className="size-5 rounded-full bg-surface shadow-sm" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium text-ink">{he.offline.toggleLabel}</span>
          <span className="text-xs text-muted">
            {enabled ? he.offline.toggleOn : he.offline.toggleOff}
          </span>
        </span>
      </label>

      {enabled ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted">
            {status
              ? `${he.offline.savedAt(formatDateTime(status.syncedAt))} · ${he.offline.recipeCount(status.recipeCount)}`
              : he.offline.notSynced}
          </p>
          <button
            type="button"
            className="btn-secondary min-h-9 px-3 py-1.5 text-xs"
            onClick={() => void handleSyncNow()}
            disabled={busy !== null}
          >
            {busy === "sync" ? he.offline.syncing : he.offline.syncNow}
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted">{he.offline.disableLocalNote}</p>
      )}

      {busyLabel ? <p className="text-xs text-muted">{busyLabel}</p> : null}

      {!supported ? (
        <p role="alert" className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">
          {he.offline.unsupported}
        </p>
      ) : null}

      <ActionFeedback state={feedback} />
    </div>
  );
}

/**
 * Light/dark picker for the theme used across the app. The active state is drawn purely with
 * `dark:` CSS (no React state), so it always matches the theme class already applied before paint.
 */
export function ProfileThemeForm() {
  return (
    <div
      role="group"
      aria-label={he.profile.themeTitle}
      className="grid w-full max-w-md grid-cols-2 gap-2"
    >
      <button
        type="button"
        onClick={() => applyTheme("light")}
        title={he.theme.light}
        className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-transparent bg-accent px-4 text-sm font-medium text-on-accent transition-colors dark:border-line dark:bg-surface dark:text-muted"
      >
        <SunIcon className="size-5" />
        {he.theme.light}
      </button>
      <button
        type="button"
        onClick={() => applyTheme("dark")}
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
