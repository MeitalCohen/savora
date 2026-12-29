/**
 * Normalizes a "return to where I was going" value into a safe, path-relative destination.
 *
 * Deep links (for example a recipe link sent by Savi/Telegram) go through the login page when
 * the browser has no session yet. Preserving that destination means the user still lands on the
 * recipe they tapped instead of being dropped on the library.
 *
 * Anything that could escape this origin (scheme URLs, protocol-relative `//host`, backslashes
 * that some browsers normalize to `/`, control characters) falls back to the library.
 */
export function sanitizeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/";

  const candidate = value.trim();
  if (candidate === "" || !candidate.startsWith("/")) return "/";
  if (candidate.startsWith("//") || candidate.startsWith("/\\")) return "/";
  if (/[\\\u0000-\u001f\u007f]/.test(candidate)) return "/";

  // Never bounce back to the login page itself (that would loop after a successful login).
  if (candidate === "/login" || candidate.startsWith("/login?") || candidate.startsWith("/login/")) {
    return "/";
  }

  return candidate;
}

/**
 * The MCP OAuth resume URL is a stateful one-shot GET: the first visit binds the signed-in user
 * to the pending authorization and the next visit continues to consent. Next.js can request a
 * post-login redirect target more than once (RSC prefetch / soft navigation), which would consume
 * the state and show "unknown or already used state". Such destinations must therefore be loaded
 * with a real, single browser navigation instead of a Server Action redirect.
 */
export function isOAuthResumePath(path: string): boolean {
  return path === "/api/mcp-auth/oauth/resume" || path.startsWith("/api/mcp-auth/oauth/resume?");
}
