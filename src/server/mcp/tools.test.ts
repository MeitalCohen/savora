import { describe, expect, it, vi } from "vitest";

import type { BotRecipeResponse } from "@/server/bot-api/service";

import { waitForImportCompletion } from "./tools";

const recipe = {
  recipe: { id: "recipe-1", title: "עוגה" },
  links: { origin: null, recipe: "https://savora.test/recipes/recipe-1" },
} as unknown as BotRecipeResponse;

describe("waitForImportCompletion", () => {
  it("returns the recipe immediately when it already exists", async () => {
    const result = await waitForImportCompletion({
      readRecipe: async () => recipe,
      readState: async () => null,
      timeoutMs: 1_000,
    });
    expect(result).toEqual({ kind: "completed", recipe });
  });

  it("keeps polling until the recipe appears", async () => {
    let reads = 0;
    let clock = 0;
    const result = await waitForImportCompletion({
      readRecipe: async () => (++reads === 2 ? recipe : null),
      readState: async () => ({ status: "running" }),
      timeoutMs: 5_000,
      intervalMs: 1_000,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    expect(result).toEqual({ kind: "completed", recipe });
    expect(reads).toBe(2);
    expect(clock).toBe(1_000);
  });

  it("returns a pending status when the wait window expires", async () => {
    let clock = 0;
    const sleep = vi.fn(async (ms: number) => {
      clock += ms;
    });
    const result = await waitForImportCompletion({
      readRecipe: async () => null,
      readState: async () => ({ status: "running" }),
      timeoutMs: 2_500,
      intervalMs: 1_000,
      now: () => clock,
      sleep,
    });
    expect(result).toEqual({ kind: "pending", state: "running" });
    expect(sleep).toHaveBeenCalledTimes(3);
    expect(clock).toBe(2_500);
  });

  it("returns the failure details of a failed import", async () => {
    const result = await waitForImportCompletion({
      readRecipe: async () => null,
      readState: async () => ({
        status: "failed",
        errorCode: "BLOCKED_URL",
        errorMessage: "This URL is not allowed.",
      }),
      timeoutMs: 1_000,
      now: () => 0,
    });
    expect(result).toEqual({
      kind: "failed",
      state: "failed",
      errorCode: "BLOCKED_URL",
      errorMessage: "This URL is not allowed.",
    });
  });

  it("reports a missing import when neither a recipe nor a job exists", async () => {
    const result = await waitForImportCompletion({
      readRecipe: async () => null,
      readState: async () => null,
      timeoutMs: 1_000,
      now: () => 0,
    });
    expect(result).toEqual({ kind: "missing" });
  });

  it("returns queued when the job is still queued at the deadline", async () => {
    const result = await waitForImportCompletion({
      readRecipe: async () => null,
      readState: async () => ({ status: "queued" }),
      timeoutMs: 0,
      now: () => 0,
    });
    expect(result).toEqual({ kind: "pending", state: "queued" });
  });
});
