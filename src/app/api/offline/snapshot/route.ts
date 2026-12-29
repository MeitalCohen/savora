import { NextResponse } from "next/server";

import { getCurrentUser } from "@/server/auth/current-user";
import { buildOfflineSnapshot } from "@/server/offline/service";

export const dynamic = "force-dynamic";

/**
 * Returns the signed-in user's full offline snapshot (recipes + folders) so the browser can save
 * it in IndexedDB. Only users who enabled the profile setting may download it.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!user.offlineEnabled) {
    return NextResponse.json({ error: "offline-disabled" }, { status: 403 });
  }

  const snapshot = await buildOfflineSnapshot(user);
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
}
