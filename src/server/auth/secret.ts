/**
 * Shared secret-strength checks for server-to-server and cookie-signing secrets.
 *
 * Length alone is not enough: `.env.example` ships readable placeholders that are longer than
 * the minimum (and therefore used to pass), so a deployment that copied the file without editing
 * could run with a publicly known signing key or bot API token. These helpers make that fail
 * closed instead of silently authenticating with a value published in the repository.
 */

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /replace[-_ ]?me/i,
  /choose[-_ ]?a[-_ ]?real/i,
  /change[-_ ]?me/i,
  /^your[-_ ]/i,
  /^<.+>$/,
  /^example\b/i,
  /^secret$/i,
  /^password$/i,
];

/** True for empty or known-example placeholder text, without the secret-variety check. */
export function isPlaceholderValue(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/** True for empty, known-example, low-variety, and other obviously non-random secrets. */
export function isPlaceholderSecret(value: string): boolean {
  const trimmed = value.trim();
  if (isPlaceholderValue(trimmed)) return true;
  // A real 32+ character random secret (or a long passphrase) easily has 8 distinct characters.
  return new Set(trimmed).size < 8;
}
