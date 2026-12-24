import { BlockList, isIP } from "node:net";
import dns from "node:dns";

import type { ImportErrorCode } from "./errors";

/**
 * URL validation and SSRF protection.
 *
 * Two layers, both required:
 * 1. `validateImportUrl` — cheap, synchronous checks on the URL itself (scheme, port,
 *    credentials, IP-literal hosts, internal-looking hostnames). Every redirect hop is
 *    validated again.
 * 2. `createSafeLookup` — the address check that actually closes DNS-rebinding: the resolver
 *    is wrapped so a hostname only connects to addresses that pass `isBlockedIpAddress`.
 *    Because the socket connects to the address the lookup returned, there is no second
 *    resolution to race.
 *
 * The block list is deliberately conservative: this app only ever needs to fetch public
 * recipe pages, so private/CGNAT/link-local/metadata/multicast space is refused outright.
 */

const MAX_URL_LENGTH = 2048;
const ALLOWED_PORTS = new Set(["", "80", "443"]);

/** Hostnames that always mean "local machine" or "cloud metadata" regardless of DNS. */
const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "kubernetes.default",
  "host.docker.internal",
  "gateway.docker.internal",
]);

/** Internal-only suffixes. A public recipe site never legitimately needs these. */
const BLOCKED_HOSTNAME_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".intranet",
  ".corp",
  ".home",
  ".lan",
  ".private",
  ".home.arpa",
];

const blockedAddresses = createBlockList();

function createBlockList(): BlockList {
  const list = new BlockList();

  // IPv4: "this network", private, CGNAT, loopback, link-local, documentation, multicast, reserved.
  for (const [network, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ] as const) {
    list.addSubnet(network, prefix, "ipv4");
  }

  // IPv6: unspecified, loopback, unique-local, link-local, multicast, documentation, plus the
  // legacy/tunnelling forms that can embed or translate to an internal IPv4 address:
  // IPv4-compatible `::a.b.c.d`, NAT64 `64:ff9b::/96` and `64:ff9b:1::/48`, 6to4 `2002::/16`,
  // Teredo `2001::/32`, and deprecated site-local `fec0::/10`.
  list.addAddress("::", "ipv6");
  list.addAddress("::1", "ipv6");
  for (const [network, prefix] of [
    ["::", 96],
    ["64:ff9b::", 96],
    ["64:ff9b:1::", 48],
    ["2001::", 32],
    ["2002::", 16],
    ["fec0::", 10],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8],
    ["2001:db8::", 32],
  ] as const) {
    list.addSubnet(network, prefix, "ipv6");
  }

  return list;
}

/** True when the address must never be fetched (private, loopback, metadata, ...). */
export function isBlockedIpAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const family = isIP(bare);
  if (family === 0) return true; // not an address at all -> refuse

  if (family === 4) return blockedAddresses.check(bare, "ipv4");

  const ipv4Mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (ipv4Mapped) return blockedAddresses.check(ipv4Mapped[1], "ipv4");

  return blockedAddresses.check(bare, "ipv6");
}

export type UrlValidation =
  | { ok: true; url: URL }
  | { ok: false; code: ImportErrorCode };

export function validateImportUrl(raw: string): UrlValidation {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length > MAX_URL_LENGTH) {
    return { ok: false, code: "INVALID_URL" };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, code: "INVALID_URL" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, code: "INVALID_URL" };
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, code: "BLOCKED_URL" };
  }
  if (!ALLOWED_PORTS.has(url.port)) {
    return { ok: false, code: "UNSAFE_PORT" };
  }

  const hostname = normalizeHostname(url.hostname);
  if (hostname === "" || hostname.includes("%")) {
    return { ok: false, code: "INVALID_URL" };
  }
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { ok: false, code: "BLOCKED_URL" };
  }
  if (BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { ok: false, code: "BLOCKED_URL" };
  }
  if (isIP(hostname) !== 0 && isBlockedIpAddress(hostname)) {
    return { ok: false, code: "BLOCKED_URL" };
  }

  return { ok: true, url };
}

export function normalizeHostname(hostname: string): string {
  return hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();
}

/**
 * DNS lookup for the HTTP client. Rejects the connection when *any* resolved address is
 * blocked, and returns the vetted addresses so the socket cannot be re-pointed later.
 *
 * Handles both lookup shapes Node uses: `options.all` (array of {address, family}) and the
 * single-address form.
 */
export function createSafeLookup(): (
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: (error: Error | null, address?: unknown, family?: number) => void,
) => void {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
      if (error) {
        callback(error);
        return;
      }
      if (addresses.length === 0) {
        callback(new Error(`No addresses for ${hostname}`));
        return;
      }

      const blocked = addresses.find((entry) => isBlockedIpAddress(entry.address));
      if (blocked) {
        callback(new Error(`Refusing to connect to ${hostname} (${blocked.address})`));
        return;
      }

      if (options.all) {
        callback(null, addresses);
        return;
      }
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}
