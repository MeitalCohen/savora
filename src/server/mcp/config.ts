/** The single OAuth scope exposed by the Savora recipe tools. */
export const MCP_SCOPE = "recipes";
export const MCP_RESOURCE_PATH = "/api/mcp";
export const MCP_OAUTH_BASE_PATH = "/api/mcp-auth";
export const MCP_OAUTH_SIGNING_KEY_ENV = "MCP_OAUTH_SIGNING_KEY";

/**
 * Public origin from APP_BASE_URL (no path, query, fragment, or credentials). The OAuth routes and
 * discovery metadata are mounted at the origin root (`/.well-known/*`, `/api/mcp-auth/*`), so a
 * path-prefixed deployment is not supported.
 */
export function getAppBaseUrl(): string | null {
  const value = (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (value === "") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.search !== "" || url.hash !== "") return null;
    if (url.username !== "" || url.password !== "") return null;
    if (url.pathname !== "/") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getMcpResourceUrl(): string | null {
  const base = getAppBaseUrl();
  return base ? `${base}${MCP_RESOURCE_PATH}` : null;
}

export function getMcpOAuthIssuer(): string | null {
  const base = getAppBaseUrl();
  return base ? `${base}${MCP_OAUTH_BASE_PATH}` : null;
}

/**
 * True when a real RSA signing key is configured. A missing or `.env.example` placeholder key
 * keeps OAuth disabled while personal MCP tokens and the env fallback keep working.
 */
export function isMcpOAuthConfigured(): boolean {
  if (getAppBaseUrl() === null) return false;
  const value = (process.env[MCP_OAUTH_SIGNING_KEY_ENV] ?? "").trim();
  if (value === "" || !value.includes("PRIVATE KEY")) return false;
  if (/replace[-_ ]?me|choose[-_ ]?a[-_ ]?real|change[-_ ]?me/i.test(value)) return false;
  return true;
}
