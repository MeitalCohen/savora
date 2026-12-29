import { NextResponse } from "next/server";

import type { OfflineKnownVersions } from "@/lib/offline/types";
import { getCurrentUser } from "@/server/auth/current-user";
import { buildOfflineSnapshot } from "@/server/offline/service";

export const dynamic = "force-dynamic";

const MAX_KNOWN_VERSIONS = 20_000;
const MAX_VERSION_LENGTH = 128;

type SyncBody = {
  userId?: unknown;
  versions?: unknown;
  incremental?: unknown;
};

function readKnownVersions(value: unknown): OfflineKnownVersions | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_KNOWN_VERSIONS) return null;

  const versions: OfflineKnownVersions = {};
  for (const [id, version] of entries) {
    if (typeof version !== "string" || version.length > MAX_VERSION_LENGTH) return null;
    versions[id] = version;
  }
  return versions;
}

/**
 * Returns the signed-in user's offline snapshot (recipes + folders) so the browser can save it
 * in IndexedDB. The body lists the recipe versions already on the device, so the answer carries
 * only new/changed recipes plus the ids that should be removed. Only users who enabled the
 * profile setting may download it.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!user.offlineEnabled) {
    return NextResponse.json({ error: "offline-disabled" }, { status: 403 });
  }

  let body: SyncBody = {};
  try {
    const parsed: unknown = await request.json();
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      body = parsed as SyncBody;
    }
  } catch {
    // A malformed body falls back to a full snapshot the device can safely replace with.
  }

  const versions = readKnownVersions(body.versions);
  const snapshot = await buildOfflineSnapshot(user, {
    userId: typeof body.userId === "string" ? body.userId : null,
    versions: versions ?? {},
    incremental: body.incremental === true && versions !== null,
  });

  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store" },
  });
}
