"use client";

import { useSyncExternalStore, type ReactNode } from "react";

import { isStandaloneDisplayMode } from "@/lib/pwa/install";

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const query = window.matchMedia("(display-mode: standalone)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getSnapshot(): boolean {
  return isStandaloneDisplayMode();
}

// Match the server render first; React updates to the device value right after hydration.
function getServerSnapshot(): boolean {
  return false;
}

/** Renders children only when Savora is running as the installed app (not a browser tab). */
export function InstalledPwaOnly({ children }: { children: ReactNode }) {
  const standalone = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return standalone ? <>{children}</> : null;
}
