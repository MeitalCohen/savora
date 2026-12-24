import { describe, expect, it } from "vitest";

import { createSafeLookup, isBlockedIpAddress, validateImportUrl } from "./url-guard";

function expectBlocked(url: string): void {
  const result = validateImportUrl(url);
  expect(result.ok, `${url} should be rejected`).toBe(false);
}

function expectOk(url: string): void {
  const result = validateImportUrl(url);
  expect(result.ok, `${url} should be accepted`).toBe(true);
}

describe("validateImportUrl — accepted URLs", () => {
  it("accepts normal public recipe URLs", () => {
    expectOk("https://www.example.com/recipes/cake");
    expectOk("http://example.com/recept/123?ref=fb#top");
    expectOk("https://example.com:443/recipe");
    expectOk("http://example.com:80/recipe");
    expectOk("https://93.184.216.34/recipe");
  });
});

describe("validateImportUrl — rejected URLs", () => {
  it("rejects non-http schemes and malformed input", () => {
    for (const url of [
      "",
      "   ",
      "not a url",
      "example.com/recipe",
      "ftp://example.com/recipe",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html,<h1>x</h1>",
      `https://example.com/${"a".repeat(3000)}`,
    ]) {
      expectBlocked(url);
    }
  });

  it("rejects loopback, private, link-local, and metadata addresses", () => {
    for (const url of [
      "http://localhost/recipe",
      "http://LOCALHOST:80/recipe",
      "http://127.0.0.1/recipe",
      "http://127.1.2.3/recipe",
      "http://0.0.0.0/recipe",
      "http://[::1]/recipe",
      "http://10.0.0.5/recipe",
      "http://172.16.4.4/recipe",
      "http://192.168.1.1/recipe",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/recipe",
      "http://[fe80::1]/recipe",
      "http://[fc00::1]/recipe",
      "http://[::127.0.0.1]/recipe",
      "http://[64:ff9b::7f00:1]/recipe",
      "http://metadata.google.internal/",
      "http://instance-data/",
    ]) {
      expectBlocked(url);
    }
  });

  it("rejects internal-looking hostnames", () => {
    for (const url of [
      "http://printer.local/recipe",
      "http://recipe.internal/",
      "http://nas.intranet/",
      "http://box.lan/",
      "http://host.docker.internal/",
      "http://anything.home.arpa/",
    ]) {
      expectBlocked(url);
    }
  });

  it("rejects credentials in the URL", () => {
    expectBlocked("https://user:pass@example.com/recipe");
    expectBlocked("https://user@example.com/recipe");
  });

  it("rejects unusual ports", () => {
    const result = validateImportUrl("https://example.com:8443/recipe");
    expect(result).toEqual({ ok: false, code: "UNSAFE_PORT" });
    expect(validateImportUrl("http://example.com:3000/recipe")).toEqual({
      ok: false,
      code: "UNSAFE_PORT",
    });
  });

  it("normalizes the URL it returns", () => {
    const result = validateImportUrl("  HTTPS://Example.COM/Recipe?x=1  ");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.url.hostname).toBe("example.com");
    expect(result.url.toString()).toBe("https://example.com/Recipe?x=1");
  });
});

describe("isBlockedIpAddress", () => {
  it("blocks private, loopback, link-local, multicast, and documentation ranges", () => {
    for (const address of [
      "10.1.2.3",
      "172.31.255.255",
      "192.168.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "0.0.0.0",
      "100.100.100.100",
      "224.0.0.1",
      "255.255.255.255",
      "198.18.0.1",
      "203.0.113.9",
      "::1",
      "::",
      "fe80::1234",
      "fc00::1",
      "ff02::1",
      "2001:db8::1",
      "::ffff:127.0.0.1",
      "::ffff:192.168.1.1",
      "::127.0.0.1",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
      "2001:0:0:0:0:0:7f00:1",
      "fec0::1",
      "::ffff:7f00:1",
      "not-an-ip",
    ]) {
      expect(isBlockedIpAddress(address), address).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const address of [
      "93.184.216.34",
      "8.8.8.8",
      "1.1.1.1",
      "2606:4700:4700::1111",
      "2a00:1450:4001:80f::200e",
      "::ffff:93.184.216.34",
    ]) {
      expect(isBlockedIpAddress(address), address).toBe(false);
    }
  });
});

describe("createSafeLookup", () => {
  it("refuses a hostname that resolves to loopback", async () => {
    const lookup = createSafeLookup();

    const error = await new Promise<Error | null>((resolve) => {
      lookup("localhost", { all: true }, (lookupError) => resolve(lookupError));
    });

    expect(error).toBeInstanceOf(Error);
  });

  it("reports a resolution failure instead of connecting", async () => {
    const lookup = createSafeLookup();

    const error = await new Promise<Error | null>((resolve) => {
      lookup("this-host-should-not-exist.invalid", { all: true }, (lookupError) =>
        resolve(lookupError),
      );
    });

    expect(error).toBeInstanceOf(Error);
  });
});
