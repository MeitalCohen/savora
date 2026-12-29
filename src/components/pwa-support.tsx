"use client";

import { useEffect } from "react";

import { registerPwaWorker } from "@/lib/offline/client";
import { initPwaInstall } from "@/lib/pwa/install";

/**
 * Registers the service worker on every page (so Chrome offers to install Savora and the offline
 * reader shell is always available) and captures the install prompt for the install buttons.
 * Recipe data is still only downloaded when the user enables offline saving in the profile.
 */
export function PwaSupport() {
  useEffect(() => {
    initPwaInstall();
    void registerPwaWorker().catch(() => undefined);
  }, []);

  return null;
}
