import { describe, expect, it } from "vitest";

import { createChannelRegistry, createSingleChannelRegistry } from "./channel-registry";
import type { BotChannel } from "./types";

function channel(name: string): BotChannel {
  return {
    name,
    async sendMessage() {},
    async answerCallback() {},
  };
}

describe("createChannelRegistry", () => {
  it("resolves channels by name and lists them in registration order", () => {
    const telegram = channel("telegram");
    const whatsapp = channel("whatsapp");
    const registry = createChannelRegistry([telegram, whatsapp]);

    expect(registry.get("telegram")).toBe(telegram);
    expect(registry.get("whatsapp")).toBe(whatsapp);
    expect(registry.get("sms")).toBeNull();
    expect(registry.names()).toEqual(["telegram", "whatsapp"]);
    expect(registry.all()).toEqual([telegram, whatsapp]);
  });

  it("rejects duplicate channel names", () => {
    expect(() =>
      createChannelRegistry([channel("telegram"), channel("telegram")]),
    ).toThrow(/Duplicate bot channel name: telegram/);
  });

  it("builds a one-channel registry", () => {
    const whatsapp = channel("whatsapp");
    const registry = createSingleChannelRegistry(whatsapp);
    expect(registry.names()).toEqual(["whatsapp"]);
    expect(registry.get("whatsapp")).toBe(whatsapp);
  });
});
