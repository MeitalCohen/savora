"use client";

import { useEffect } from "react";

import { clearOfflineData } from "@/lib/offline/client";

/**
 * Removes any device-local recipe copy when a signed-out visitor lands on the login page.
 * This catches devices whose account was removed elsewhere: their old session is rejected here,
 * so the offline snapshot must not remain readable after the account is gone.
 */
export function ClearOfflineDataOnMount() {
  useEffect(() => {
    void clearOfflineData().catch(() => undefined);
  }, []);

  return null;
}
