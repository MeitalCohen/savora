/**
 * Minimal in-memory login throttle.
 *
 * Deliberately simple: this is a single-user personal app, so a Map in module scope is
 * enough to stop casual password guessing. It resets on restart and is per-process,
 * which is documented as a known limitation (a real deployment would move it to the
 * database or a shared store).
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_KEYS = 1000;

type Entry = { count: number; resetAt: number };

const attempts = new Map<string, Entry>();

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };

export function checkLoginRateLimit(key: string): RateLimitResult {
  pruneIfNeeded();
  const entry = attempts.get(key);
  const now = Date.now();

  if (!entry || entry.resetAt <= now) return { allowed: true, retryAfterSeconds: 0 };
  if (entry.count < MAX_ATTEMPTS) return { allowed: true, retryAfterSeconds: 0 };

  return {
    allowed: false,
    retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
  };
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = attempts.get(key);

  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}

/** Exposed for tests only. */
export function resetLoginRateLimitForTests(): void {
  attempts.clear();
}

function pruneIfNeeded(): void {
  if (attempts.size < MAX_KEYS) return;
  const now = Date.now();
  for (const [key, entry] of attempts) {
    if (entry.resetAt <= now) attempts.delete(key);
  }
}
