"use client";

import { useActionState, useRef, useState, useSyncExternalStore } from "react";

import { he } from "@/lib/i18n/he";
import {
  createInviteAction,
  type CreateInviteActionState,
} from "@/server/admin/invite-actions";

const initialState: CreateInviteActionState = { error: null, created: null };

/** Kept inline (not imported from the server module) so no server-only code enters the bundle. */
const TTL_DAY_OPTIONS = [1, 7, 30, 90] as const;

const subscribeToOrigin = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => "";

/**
 * Admin form that creates a single-use signup invitation. The generated link is shown once,
 * with a copy button; only the token's hash is stored, so the list cannot show it again.
 */
export function InviteCreateForm() {
  const [state, formAction, pending] = useActionState(createInviteAction, initialState);
  const origin = useSyncExternalStore(subscribeToOrigin, getOrigin, getServerOrigin);
  // The copy confirmation belongs to one specific link; a newly created link changes the path
  // and naturally drops the previous confirmation without an effect.
  const [copyResult, setCopyResult] = useState<{ path: string; ok: boolean } | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);

  const link = state.created ? `${origin}${state.created.path}` : "";
  const copied = copyResult?.ok === true && copyResult.path === state.created?.path;
  const copyFailed = copyResult?.ok === false && copyResult.path === state.created?.path;

  async function copyLink() {
    const path = state.created?.path;
    if (!link || !path) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        linkRef.current?.select();
        if (!document.execCommand("copy")) throw new Error("copy failed");
      }
      setCopyResult({ path, ok: true });
    } catch {
      setCopyResult({ path, ok: false });
      linkRef.current?.select();
    }
  }

  return (
    <section className="card flex flex-col gap-4 p-4">
      <h2 className="section-title">{he.admin.invites.createTitle}</h2>

      <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="label" htmlFor="invite-note">
            {he.admin.invites.note}
          </label>
          <input
            id="invite-note"
            name="note"
            className="field"
            maxLength={120}
            placeholder={he.admin.invites.notePlaceholder}
          />
        </div>
        <div className="sm:w-40">
          <label className="label" htmlFor="invite-expiry">
            {he.admin.invites.expiry}
          </label>
          <select id="invite-expiry" name="expiresInDays" className="field" defaultValue="7">
            {TTL_DAY_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {he.admin.invites.days(days)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-primary sm:w-auto" disabled={pending}>
          {pending ? he.admin.invites.creating : he.admin.invites.create}
        </button>
      </form>

      {state.error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}

      {state.created ? (
        <div className="rounded-xl border border-success/30 bg-success-soft p-3">
          <p className="text-sm font-semibold text-success">{he.admin.invites.createdTitle}</p>
          <p className="mt-1 text-xs text-muted">{he.admin.invites.createdHint}</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <label className="sr-only" htmlFor="invite-link">
              {he.admin.invites.linkLabel}
            </label>
            <input
              ref={linkRef}
              id="invite-link"
              readOnly
              value={link}
              dir="ltr"
              className="field flex-1 text-xs"
              onFocus={(event) => event.currentTarget.select()}
            />
            <button type="button" className="btn-secondary" onClick={copyLink}>
              {he.admin.invites.copy}
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            {he.admin.invites.expiresAt(formatExpiry(state.created.expiresAt))}
          </p>
          {copied ? (
            <p role="status" className="mt-2 text-xs text-success">
              {he.admin.invites.copied}
            </p>
          ) : null}
          {copyFailed ? (
            <p role="status" className="mt-2 text-xs text-danger">
              {he.admin.invites.copyFailed}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function formatExpiry(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("he-IL", { dateStyle: "medium", timeStyle: "short" });
}
