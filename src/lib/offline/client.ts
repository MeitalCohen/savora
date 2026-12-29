import { mergeOfflineSnapshot } from "./merge";
import { deleteOfflineDatabase, readOfflineSnapshot, writeOfflineSnapshot } from "./store";
import {
  OFFLINE_SNAPSHOT_VERSION,
  type OfflineKnownVersions,
  type OfflineSnapshot,
  type OfflineSnapshotDelta,
} from "./types";

const WORKER_MESSAGE_TIMEOUT_MS = 20_000;
const OFFLINE_UPDATED_EVENT = "savora-offline-updated";

export type LocalOfflineStatus = {
  recipeCount: number;
  syncedAt: string;
};

/** True when this browser can keep a service worker + IndexedDB copy. */
export function supportsOfflineReading(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof indexedDB !== "undefined"
  );
}

/** Fired after the device copy is refreshed or removed, so profile UI can update its status. */
export function notifyOfflineUpdated(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OFFLINE_UPDATED_EVENT));
}

export function onOfflineUpdated(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(OFFLINE_UPDATED_EVENT, listener);
  return () => window.removeEventListener(OFFLINE_UPDATED_EVENT, listener);
}

const OFFLINE_SYNC_REQUESTED_EVENT = "savora-offline-sync-requested";
let pendingSyncAfterNavigation = false;

/** Ask the mounted OfflineSupport to refresh the device copy now. */
export function requestOfflineSync(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OFFLINE_SYNC_REQUESTED_EVENT));
}

export function onOfflineSyncRequested(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(OFFLINE_SYNC_REQUESTED_EVENT, listener);
  return () => window.removeEventListener(OFFLINE_SYNC_REQUESTED_EVENT, listener);
}

/**
 * Marks the next client-side route change as following a recipe save. OfflineSupport consumes
 * this and refreshes immediately instead of waiting for the normal route-change throttle.
 * Used by save flows whose server action redirects before the client can react.
 */
export function requestOfflineSyncAfterNavigation(): void {
  pendingSyncAfterNavigation = true;
}

export function consumePendingOfflineSync(): boolean {
  if (!pendingSyncAfterNavigation) return false;
  pendingSyncAfterNavigation = false;
  return true;
}

export async function readLocalOfflineStatus(): Promise<LocalOfflineStatus | null> {
  const snapshot = await readOfflineSnapshot();
  if (!snapshot) return null;
  return { recipeCount: snapshot.recipes.length, syncedAt: snapshot.generatedAt };
}

const LAST_SYNC_STORAGE_KEY = "savora-offline-last-sync";

/**
 * Last successful snapshot sync on this device, persisted across full page loads so background
 * refreshes stay throttled when the user navigates (the header's home link is a full navigation).
 */
export function readLastOfflineSyncAt(): number {
  if (typeof window === "undefined") return 0;
  try {
    const value = Number.parseInt(window.localStorage.getItem(LAST_SYNC_STORAGE_KEY) ?? "", 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function rememberOfflineSync(at: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(at));
  } catch {
    // Storage being unavailable only means the throttle resets on the next page load.
  }
}

function forgetOfflineSync(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LAST_SYNC_STORAGE_KEY);
  } catch {
    // Best effort; the device copy itself is already gone.
  }
}

let syncInFlight: Promise<OfflineSnapshot> | null = null;

/**
 * Downloads the recipes that changed since the device copy was last refreshed, applies them to
 * IndexedDB, and drops recipes that were removed from the live library. Concurrent callers
 * (profile toggle, layout sync, returning online) share one request.
 */
export function syncOfflineSnapshot(): Promise<OfflineSnapshot> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = downloadSnapshot().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

function knownVersionsOf(snapshot: OfflineSnapshot | null): OfflineKnownVersions {
  if (!snapshot) return {};
  return Object.fromEntries(snapshot.recipes.map((recipe) => [recipe.id, recipe.version]));
}

async function downloadSnapshot(): Promise<OfflineSnapshot> {
  if (!supportsOfflineReading()) throw new Error("OFFLINE_UNSUPPORTED");

  const existing = await readOfflineSnapshot();
  const response = await fetch("/api/offline/snapshot", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      // The user id lets the server ignore stale versions when the device copy belongs to a
      // different account; it then answers with a full list.
      userId: existing?.user.id ?? null,
      versions: knownVersionsOf(existing),
      incremental: existing !== null,
    }),
  });
  if (!response.ok) throw new Error(`OFFLINE_SNAPSHOT_${response.status}`);

  const delta = parseDelta(await response.json());
  const snapshot = mergeOfflineSnapshot(existing, delta);
  await writeOfflineSnapshot(snapshot);
  rememberOfflineSync(Date.now());
  notifyOfflineUpdated();
  return snapshot;
}

function parseDelta(value: unknown): OfflineSnapshotDelta {
  if (typeof value !== "object" || value === null) {
    throw new Error("OFFLINE_SNAPSHOT_INVALID");
  }
  const delta = value as Partial<OfflineSnapshotDelta>;
  if (
    delta.version !== OFFLINE_SNAPSHOT_VERSION ||
    typeof delta.generatedAt !== "string" ||
    typeof delta.user !== "object" ||
    delta.user === null ||
    typeof delta.user.id !== "string" ||
    typeof delta.full !== "boolean" ||
    !Array.isArray(delta.recipes) ||
    !Array.isArray(delta.removedRecipeIds) ||
    !Array.isArray(delta.categories)
  ) {
    throw new Error("OFFLINE_SNAPSHOT_INVALID");
  }
  return delta as OfflineSnapshotDelta;
}

function workerScriptUrl(): string {
  // `?dev=1` tells the worker to prefer the network for build assets, so a dev server never
  // serves stale chunks from Cache Storage. Production hashed assets are immutable.
  return process.env.NODE_ENV === "production" ? "/sw.js" : "/sw.js?dev=1";
}

/** Registers the service worker and makes sure the offline app shell is cached. */
export async function ensureOfflineWorker(): Promise<ServiceWorkerRegistration> {
  if (!supportsOfflineReading()) throw new Error("OFFLINE_UNSUPPORTED");

  const registration = await navigator.serviceWorker.register(workerScriptUrl(), {
    scope: "/",
  });
  await navigator.serviceWorker.ready;
  const worker =
    registration.active ?? registration.waiting ?? registration.installing ?? null;
  if (!worker) throw new Error("OFFLINE_WORKER_UNAVAILABLE");
  await sendWorkerMessage(worker, { type: "WARM_OFFLINE" });
  return registration;
}

/**
 * Registers the service worker on every page, independent of the offline-reading preference.
 * Chrome needs a registered worker to offer installation, and the worker's cached `/offline`
 * shell is what an installed app shows when the network is unavailable.
 */
export async function registerPwaWorker(): Promise<void> {
  if (!supportsOfflineReading()) return;
  await ensureOfflineWorker();
}

type OfflineWorkerMessage = { type: "WARM_OFFLINE" };

function sendWorkerMessage(
  worker: ServiceWorker,
  message: OfflineWorkerMessage,
  timeoutMs: number = WORKER_MESSAGE_TIMEOUT_MS,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      channel.port1.close();
      reject(new Error("OFFLINE_WORKER_TIMEOUT"));
    }, timeoutMs);

    channel.port1.onmessage = (event: MessageEvent<{ ok?: boolean } | undefined>) => {
      window.clearTimeout(timer);
      channel.port1.close();
      if (event.data?.ok === false) reject(new Error("OFFLINE_WORKER_ERROR"));
      else resolve();
    };

    worker.postMessage(message, [channel.port2]);
  });
}

/**
 * Turns on device-local saving: registers the worker, caches the offline shell, and downloads
 * the first snapshot. Call only after the server-side profile toggle succeeded.
 */
export async function prepareOfflineOnDevice(): Promise<OfflineSnapshot> {
  await ensureOfflineWorker();
  const snapshot = await syncOfflineSnapshot();
  await requestPersistentStorage();
  return snapshot;
}

async function requestPersistentStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Best effort: the copy still works, the browser may just evict it when space is low.
  }
}

/**
 * Removes the device-local recipe copy (sign-out, or turning offline saving off).
 *
 * The PWA service worker and its cached reader shell stay in place: they contain no recipe data,
 * and they are what lets an installed app still open offline (showing the reader's "no local
 * copy" message) after the snapshot is removed.
 */
export async function clearOfflineData(): Promise<void> {
  if (typeof window === "undefined") return;

  let failed = false;
  try {
    await deleteOfflineDatabase();
  } catch {
    failed = true;
  }

  if (!failed) forgetOfflineSync();
  notifyOfflineUpdated();
  if (failed) throw new Error("OFFLINE_CLEAR_FAILED");
}
