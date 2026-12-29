"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { he } from "@/lib/i18n/he";
import { scheduleIdleTask } from "@/lib/idle";
import {
  clearOfflineData,
  consumePendingOfflineSync,
  ensureOfflineWorker,
  onOfflineSyncRequested,
  readLastOfflineSyncAt,
  syncOfflineSnapshot,
} from "@/lib/offline/client";

const NAVIGATION_SYNC_INTERVAL_MS = 5 * 60_000;
const VISIBILITY_SYNC_INTERVAL_MS = 5 * 60_000;
const PERIODIC_SYNC_INTERVAL_MS = 10 * 60_000;

function subscribeToConnection(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function getOfflineSnapshot(): boolean {
  return !navigator.onLine;
}

function getServerOfflineSnapshot(): boolean {
  return false;
}

/**
 * Keeps the device copy fresh for users who enabled offline saving, shows an offline banner,
 * and makes the app's internal links fall back to the cached offline reader when offline.
 * Renders nothing visible while online.
 */
export function OfflineSupport({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const offline = useSyncExternalStore(
    subscribeToConnection,
    getOfflineSnapshot,
    getServerOfflineSnapshot,
  );
  const lastSyncRef = useRef(0);
  const syncingRef = useRef(false);
  const queuedSyncRef = useRef(false);

  const refresh = useCallback(
    async (minIntervalMs: number) => {
      if (!enabled) return;
      if (typeof navigator === "undefined" || !navigator.onLine) return;
      if (syncingRef.current) {
        // A forced refresh (after a recipe save) must not be lost behind an in-flight sync
        // that may have been answered before the save committed.
        if (minIntervalMs === 0) queuedSyncRef.current = true;
        return;
      }
      if (minIntervalMs > 0 && Date.now() - lastSyncRef.current < minIntervalMs) return;

      syncingRef.current = true;
      try {
        do {
          queuedSyncRef.current = false;
          await ensureOfflineWorker();
          await syncOfflineSnapshot();
          lastSyncRef.current = Date.now();
        } while (queuedSyncRef.current && enabled);
      } catch {
        // Best effort: a failed refresh leaves the previous device copy usable.
        queuedSyncRef.current = false;
      } finally {
        syncingRef.current = false;
      }
    },
    [enabled],
  );

  const refreshWhenIdle = useCallback(
    (minIntervalMs: number) =>
      scheduleIdleTask(() => {
        void refresh(minIntervalMs);
      }),
    [refresh],
  );

  // Turn the device copy on/off when the profile setting changes (including on first mount,
  // when another device turned the setting on).
  useEffect(() => {
    if (!enabled) {
      lastSyncRef.current = 0;
      queuedSyncRef.current = false;
      void clearOfflineData().catch(() => undefined);
      return;
    }
    // React refs reset on every full page load; restore the persisted timestamp so refreshing
    // the whole snapshot stays throttled across real navigations instead of running on each
    // click of the plain-anchor home link.
    lastSyncRef.current = readLastOfflineSyncAt();
    return refreshWhenIdle(NAVIGATION_SYNC_INTERVAL_MS);
  }, [enabled, refreshWhenIdle]);

  // Refresh after route changes, when the tab becomes visible, and periodically. A route change
  // that follows a save is forced, so a brand-new recipe is in the local copy right away.
  useEffect(() => {
    const forced = consumePendingOfflineSync();
    if (forced) {
      void refresh(0);
      return;
    }
    return refreshWhenIdle(NAVIGATION_SYNC_INTERVAL_MS);
  }, [pathname, refresh, refreshWhenIdle]);

  // Saves that stay on the same page (favorite, cooking attempt, conversation candidate, ...)
  // ask for an immediate refresh explicitly.
  useEffect(() => {
    const stopListening = onOfflineSyncRequested(() => {
      void refresh(0);
    });
    return stopListening;
  }, [refresh]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh(VISIBILITY_SYNC_INTERVAL_MS);
      }
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh(PERIODIC_SYNC_INTERVAL_MS);
      }
    }, PERIODIC_SYNC_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.clearInterval(interval);
    };
  }, [refresh]);

  // Refresh immediately when the network returns.
  useEffect(() => {
    const handleOnline = () => {
      void refresh(0);
    };

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [refresh]);

  // While offline, a Next.js Link would try an RSC fetch that cannot succeed. Force those
  // clicks to be full navigations so the service worker can serve the cached offline reader.
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (navigator.onLine) return;
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const element = event.target as Element | null;
      const anchor = element?.closest?.("a");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      const target = anchor.getAttribute("target");
      if (target && target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      event.preventDefault();
      window.location.assign(href);
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-surface/95 px-4 py-2 shadow-lg backdrop-blur"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-ink">{he.offline.banner}</span>
        <a href="/offline" className="btn-primary min-h-9 px-3 py-1.5 text-xs">
          {he.offline.bannerAction}
        </a>
      </div>
    </div>
  );
}
