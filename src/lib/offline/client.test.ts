import { afterEach, describe, expect, it, vi } from "vitest";

import {
  consumePendingOfflineSync,
  onOfflineSyncRequested,
  requestOfflineSync,
  requestOfflineSyncAfterNavigation,
} from "./client";

afterEach(() => {
  vi.unstubAllGlobals();
  consumePendingOfflineSync();
});

describe("offline sync requests", () => {
  it("consumes the pending navigate-and-sync flag exactly once", () => {
    expect(consumePendingOfflineSync()).toBe(false);

    requestOfflineSyncAfterNavigation();
    expect(consumePendingOfflineSync()).toBe(true);
    expect(consumePendingOfflineSync()).toBe(false);
  });

  it("dispatches an immediate sync request that listeners can unsubscribe from", () => {
    vi.stubGlobal("window", new EventTarget());

    let calls = 0;
    const stop = onOfflineSyncRequested(() => {
      calls += 1;
    });

    requestOfflineSync();
    expect(calls).toBe(1);

    stop();
    requestOfflineSync();
    expect(calls).toBe(1);
  });
});
