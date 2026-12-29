"use client";

import { useEffect } from "react";

import { scheduleIdleTask } from "@/lib/idle";
import { registerPwaWorker } from "@/lib/offline/client";
import { initPwaInstall } from "@/lib/pwa/install";

/**
 * Registers the service worker on every page (so Chrome offers to install Savora and the offline
 * reader shell is always available) and captures the install prompt for the install buttons.
 * Recipe data is still only downloaded when the user enables offline saving in the profile.
 * Worker registration is deferred to idle so it never competes with the initial page load.
 */
export function PwaSupport() {
  useEffect(() => {
    initPwaInstall();
    return scheduleIdleTask(() => {
      void registerPwaWorker().catch(() => undefined);
    });
  }, []);

  return null;
}
