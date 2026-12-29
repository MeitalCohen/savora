"use client";

import { useState, useSyncExternalStore } from "react";

import { he } from "@/lib/i18n/he";
import {
  getPwaInstallServerSnapshot,
  getPwaInstallSnapshot,
  promptPwaInstall,
  subscribePwaInstall,
} from "@/lib/pwa/install";

function usePwaInstallState() {
  return useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getPwaInstallServerSnapshot,
  );
}

/**
 * Profile section that explains how to install Savora as an Android app and shows the browser's
 * install dialog when Chrome has offered it. Without an install prompt (inside Telegram's
 * in-app browser, for example), it shows the manual Chrome instructions instead.
 */
export function PwaInstallCard() {
  const { canInstall, installed } = usePwaInstallState();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleInstall() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await promptPwaInstall();
      if (outcome === "dismissed") setMessage(he.pwa.dismissed);
    } catch {
      setMessage(he.pwa.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3 p-5 md:col-span-2">
      <div className="flex flex-col gap-1">
        <h2 className="section-title">{he.pwa.title}</h2>
        <p className="hint">{he.pwa.hint}</p>
      </div>

      {installed ? (
        <p className="text-sm font-medium text-ink">{he.pwa.installed}</p>
      ) : canInstall ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleInstall()}
            disabled={busy}
          >
            {busy ? he.pwa.installing : he.pwa.install}
          </button>
        </div>
      ) : (
        <p className="text-xs text-muted">{he.pwa.unavailable}</p>
      )}

      {message ? (
        <p role="status" className="text-xs text-muted">
          {message}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Account-menu item that triggers the install dialog while Chrome is offering it. Hidden when the
 * browser has not announced installability, so the menu is unchanged inside in-app browsers.
 */
export function PwaInstallMenuItem({ onDone }: { onDone: () => void }) {
  const { canInstall } = usePwaInstallState();
  const [busy, setBusy] = useState(false);

  if (!canInstall) return null;

  async function handleInstall() {
    if (busy) return;
    setBusy(true);
    try {
      await promptPwaInstall();
    } catch {
      // The profile card explains the fallback; the menu just closes.
    } finally {
      setBusy(false);
      onDone();
    }
  }

  return (
    <button
      type="button"
      role="menuitem"
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-paper focus-visible:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:opacity-60"
      disabled={busy}
      onClick={() => void handleInstall()}
    >
      <InstallIcon className="size-5 text-muted" />
      {busy ? he.pwa.installing : he.pwa.install}
    </button>
  );
}

const iconProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function InstallIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
    </svg>
  );
}
