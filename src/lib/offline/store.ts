import {
  OFFLINE_SNAPSHOT_VERSION,
  type OfflineRecipe,
  type OfflineSnapshot,
} from "./types";

const DB_NAME = "savora-offline";
const DB_VERSION = 1;
const STORE_NAME = "state";
const SNAPSHOT_KEY = "snapshot";

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error("INDEXEDDB_UNAVAILABLE"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("INDEXEDDB_OPEN_FAILED"));
    request.onblocked = () => reject(new Error("INDEXEDDB_BLOCKED"));
  });
}

function readValue(): Promise<unknown> {
  return openDatabase().then(
    (db) =>
      new Promise<unknown>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, "readonly");
        const request = transaction.objectStore(STORE_NAME).get(SNAPSHOT_KEY);
        let result: unknown;

        request.onsuccess = () => {
          result = request.result;
        };
        transaction.oncomplete = () => {
          db.close();
          resolve(result);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error ?? new Error("INDEXEDDB_READ_FAILED"));
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error ?? new Error("INDEXEDDB_READ_ABORTED"));
        };
      }),
  );
}

function writeValue(value: unknown): Promise<void> {
  return openDatabase().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put(value, SNAPSHOT_KEY);
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error ?? new Error("INDEXEDDB_WRITE_FAILED"));
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error ?? new Error("INDEXEDDB_WRITE_ABORTED"));
        };
      }),
  );
}

function isOfflineRecipe(value: unknown): value is OfflineRecipe {
  if (typeof value !== "object" || value === null) return false;
  const recipe = value as Partial<OfflineRecipe>;
  return typeof recipe.id === "string" && typeof recipe.version === "string";
}

function isOfflineSnapshot(value: unknown): value is OfflineSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Partial<OfflineSnapshot>;
  return (
    snapshot.version === OFFLINE_SNAPSHOT_VERSION &&
    typeof snapshot.generatedAt === "string" &&
    typeof snapshot.user === "object" &&
    snapshot.user !== null &&
    typeof snapshot.user.id === "string" &&
    Array.isArray(snapshot.recipes) &&
    snapshot.recipes.every(isOfflineRecipe) &&
    Array.isArray(snapshot.categories)
  );
}

/** The saved device copy, or null when this device has none (or storage is unavailable). */
export async function readOfflineSnapshot(): Promise<OfflineSnapshot | null> {
  if (!hasIndexedDb()) return null;
  try {
    const value = await readValue();
    return isOfflineSnapshot(value) ? value : null;
  } catch {
    return null;
  }
}

/** Replaces the device copy. Throws when IndexedDB is unavailable or full. */
export async function writeOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  await writeValue(snapshot);
}

/** Best-effort removal of the whole offline database. */
export function deleteOfflineDatabase(): Promise<void> {
  return new Promise((resolve) => {
    if (!hasIndexedDb()) {
      resolve();
      return;
    }
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}
