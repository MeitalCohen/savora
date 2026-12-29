/**
 * Normalizes the address the user types into the setup screen.
 *
 * Accepts `host:port` (assumed http, handy for a LAN dev server), full http(s) URLs, and rejects
 * anything that is not a web origin. Returns the origin (scheme + host + port), because Savora is
 * served from the root of its deployment.
 */
export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const parsed = parseUrl(candidate);
  if (!parsed) return null;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!parsed.hostname) return null;
  return parsed.origin;
}

export function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
