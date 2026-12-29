import type { Metadata } from "next";

import { OfflineApp } from "@/components/offline-app";
import { he } from "@/lib/i18n/he";

export const metadata: Metadata = { title: he.offline.pageTitle };

// The shell must be served as a static document so the service worker can cache it.
export const dynamic = "force-static";

export default function OfflinePage() {
  return <OfflineApp />;
}
