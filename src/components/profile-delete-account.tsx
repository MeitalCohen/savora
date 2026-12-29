"use client";

import { useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { TrashIcon } from "@/components/confirm-action-button";
import { he } from "@/lib/i18n/he";
import { clearOfflineData } from "@/lib/offline/client";
import { deleteOwnAccountAction } from "@/server/auth/profile-actions";

/**
 * Self-service account removal.
 *
 * After the server confirms that the account is inactive and its content was removed, this
 * device's offline snapshot is deleted too before the browser leaves for the login page. The
 * login page clears any remaining device copy as a safeguard for other devices.
 */
export function ProfileDeleteAccount() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"deleting" | "clearing" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setOpen(false);
    setBusy("deleting");
    setError(null);

    try {
      const result = await deleteOwnAccountAction();
      if (result.error) {
        setError(result.error);
        setBusy(null);
        return;
      }
    } catch {
      setError(he.profile.deleteAccountFailed);
      setBusy(null);
      return;
    }

    setBusy("clearing");
    try {
      await clearOfflineData();
    } catch {
      // The account is already inactive; do not leave the user stuck on the profile page if the
      // browser refuses to delete IndexedDB. The login page retries the cleanup on mount.
    }
    // A full navigation (not the client router) drops any cached authenticated RSC payloads
    // after the account has been removed.
    window.location.replace("/login?accountDeleted=1");
  }

  const busyLabel =
    busy === "deleting"
      ? he.profile.deleteAccountDeleting
      : busy === "clearing"
        ? he.profile.deleteAccountClearing
        : null;

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        className="btn-danger w-fit"
        onClick={() => setOpen(true)}
        disabled={busy !== null}
      >
        <TrashIcon className="size-4" />
        {busyLabel ?? he.profile.deleteAccountButton}
      </button>

      {busyLabel ? (
        <p role="status" className="text-xs text-muted">
          {busyLabel}
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <ConfirmDialog
        open={open}
        title={he.profile.deleteAccountDialogTitle}
        body={he.profile.deleteAccountDialogBody}
        confirmLabel={he.profile.deleteAccountConfirm}
        cancelLabel={he.common.cancel}
        onCancel={() => setOpen(false)}
        onConfirm={() => void handleConfirm()}
      />
    </div>
  );
}
