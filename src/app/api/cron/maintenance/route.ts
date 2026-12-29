import { timingSafeEqual } from "node:crypto";

import { after, NextResponse } from "next/server";

import { runMaintenancePass } from "@/server/maintenance/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "cache-control": "no-store" };

function configuredSecret(): string {
  return (process.env.MAINTENANCE_CRON_SECRET ?? process.env.CRON_SECRET ?? "").trim();
}

function secretMatches(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function isAuthorized(request: Request, expected: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const bearer = authorization.startsWith("Bearer ")
    ? authorization.slice("Bearer ".length).trim()
    : "";
  const headerSecret = (request.headers.get("x-maintenance-secret") ?? "").trim();
  return secretMatches(bearer, expected) || secretMatches(headerSecret, expected);
}

/**
 * Runs the maintenance pass after the response so a scheduler call returns immediately; the
 * work continues inside the same invocation up to the route's duration limit. A killed
 * invocation leaves stale rows behind for the next run to reclaim.
 */
function scheduleMaintenance(): void {
  const task = async (): Promise<void> => {
    try {
      const result = await runMaintenancePass();
      const { importJobs, conversationImports, purged, botEvents } = result;
      if (
        importJobs.length > 0 ||
        conversationImports.length > 0 ||
        purged.trash > 0 ||
        purged.conversationImports > 0 ||
        purged.activity > 0 ||
        botEvents.attempted > 0
      ) {
        console.log(
          `[maintenance] recovered ${importJobs.length} import job(s), ${conversationImports.length} conversation import(s); purged trash=${purged.trash}, conversations=${purged.conversationImports}, activity=${purged.activity}; bot events attempted=${botEvents.attempted}, published=${botEvents.published}, retrying=${botEvents.retrying}, failed=${botEvents.failed}`,
        );
      }
    } catch (error) {
      console.error("[maintenance] scheduled pass failed", error);
    }
  };

  try {
    after(task);
  } catch {
    // Outside a Next.js request scope (for example an in-process test) run it directly.
    void task();
  }
}

async function runMaintenance(request: Request): Promise<NextResponse> {
  const expected = configuredSecret();
  if (expected === "") {
    return NextResponse.json(
      { error: "maintenance-disabled", message: "Set MAINTENANCE_CRON_SECRET to enable." },
      { status: 503, headers: NO_STORE },
    );
  }
  if (!isAuthorized(request, expected)) {
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: NO_STORE },
    );
  }

  // `?sync=1` is for manual runs and debugging; the scheduled caller should use the fast path.
  if (new URL(request.url).searchParams.get("sync") === "1") {
    const result = await runMaintenancePass();
    return NextResponse.json({ ok: true, result }, { status: 200, headers: NO_STORE });
  }

  scheduleMaintenance();
  return NextResponse.json({ ok: true, scheduled: true }, { status: 202, headers: NO_STORE });
}

/** GET and POST are both accepted so any scheduler can drive the pass. */
export async function GET(request: Request): Promise<NextResponse> {
  return runMaintenance(request);
}

export async function POST(request: Request): Promise<NextResponse> {
  return runMaintenance(request);
}
