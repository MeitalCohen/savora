import { afterEach, describe, expect, it, vi } from "vitest";

type FakeWindow = EventTarget & {
  matchMedia: (query: string) => { matches: boolean };
};

function stubBrowser(options: { standaloneDisplay?: boolean } = {}): FakeWindow {
  const fakeWindow = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: options.standaloneDisplay === true }),
  }) as FakeWindow;
  vi.stubGlobal("window", fakeWindow);
  vi.stubGlobal("navigator", { standalone: false });
  return fakeWindow;
}

async function loadInstallModule() {
  vi.resetModules();
  return import("./install");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PWA install prompt", () => {
  it("captures beforeinstallprompt and consumes the event once", async () => {
    const fakeWindow = stubBrowser();
    const install = await loadInstallModule();
    install.initPwaInstall();

    expect(install.getPwaInstallSnapshot()).toEqual({ canInstall: false, installed: false });

    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: "accepted", platform: "android" }),
    });
    fakeWindow.dispatchEvent(event);

    expect(install.getPwaInstallSnapshot()).toEqual({ canInstall: true, installed: false });
    expect(event.defaultPrevented).toBe(true);

    await expect(install.promptPwaInstall()).resolves.toBe("accepted");
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(install.getPwaInstallSnapshot()).toEqual({ canInstall: false, installed: false });
    await expect(install.promptPwaInstall()).resolves.toBe("unavailable");
  });

  it("reports a dismissed install choice", async () => {
    const fakeWindow = stubBrowser();
    const install = await loadInstallModule();
    install.initPwaInstall();

    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "android" }),
    });
    fakeWindow.dispatchEvent(event);

    await expect(install.promptPwaInstall()).resolves.toBe("dismissed");
  });

  it("marks the app as installed after appinstalled", async () => {
    const fakeWindow = stubBrowser();
    const install = await loadInstallModule();
    install.initPwaInstall();

    fakeWindow.dispatchEvent(new Event("appinstalled"));

    expect(install.getPwaInstallSnapshot()).toEqual({ canInstall: false, installed: true });
  });

  it("starts installed when already running in standalone display mode", async () => {
    stubBrowser({ standaloneDisplay: true });
    const install = await loadInstallModule();
    install.initPwaInstall();

    expect(install.getPwaInstallSnapshot()).toEqual({ canInstall: false, installed: true });
  });
});
