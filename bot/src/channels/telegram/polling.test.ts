import { describe, expect, it } from "vitest";

import { runTelegramPolling } from "./polling";

describe("runTelegramPolling", () => {
  it("advances the offset and feeds each update to the handler", async () => {
    const controller = new AbortController();
    const offsets: Array<number | undefined> = [];
    const batches: unknown[][] = [
      [{ update_id: 10 }, { update_id: 11 }],
      [{ update_id: 12 }],
    ];
    const handled: number[] = [];

    await runTelegramPolling({
      api: {
        async getUpdates(input) {
          offsets.push(input.offset);
          return batches.shift() ?? [];
        },
      },
      onUpdate: async (update) => {
        handled.push((update as { update_id: number }).update_id);
        if (handled.length === 3) controller.abort();
      },
      log: () => {},
      signal: controller.signal,
      sleep: async () => {},
    });

    expect(handled).toEqual([10, 11, 12]);
    expect(offsets).toEqual([undefined, 12]);
  });

  it("retries the same update when the handler throws instead of dropping it", async () => {
    const controller = new AbortController();
    const offsets: Array<number | undefined> = [];
    const batches: unknown[][] = [[{ update_id: 5 }], [{ update_id: 5 }]];
    let attempts = 0;

    await runTelegramPolling({
      api: {
        async getUpdates(input) {
          offsets.push(input.offset);
          return batches.shift() ?? [];
        },
      },
      onUpdate: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("database is busy");
        controller.abort();
      },
      log: () => {},
      signal: controller.signal,
      sleep: async () => {},
    });

    expect(attempts).toBe(2);
    expect(offsets).toEqual([undefined, undefined]);
  });

  it("stops immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;

    await runTelegramPolling({
      api: {
        async getUpdates() {
          calls += 1;
          return [];
        },
      },
      onUpdate: async () => {},
      log: () => {},
      signal: controller.signal,
      sleep: async () => {},
    });

    expect(calls).toBe(0);
  });
});
