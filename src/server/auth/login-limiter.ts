/**
 * Minimal in-memory login throttle.
 *
 * An attempt is reserved **synchronously, before** the async database lookup and scrypt check.
 * That ordering is what makes the limit real: checking first and recording the failure later
 * lets a concurrent burst all pass the check while the first password hash is still running.
 *
 * Two windows are enforced:
 * - per sign-in email: 5 failures per 15 minutes, so one account cannot be ground through passwords;
 * - process-wide: 120 failures per 15 minutes, which bounds the scrypt/DB work an attacker can
 *   force with a fresh email on every request.
 *
 * Still a deliberately small, per-process in-memory store: a restart resets it and multiple app
 * replicas do not share it. The map is bounded so rotating emails cannot grow memory forever.
 */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_LOGIN_ATTEMPTS = 5;
export const MAX_GLOBAL_LOGIN_ATTEMPTS = 120;
const MAX_KEYS = 1000;

type Entry = { count: number; resetAt: number };

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };

export class AttemptWindow {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly maxEntries: number) {}

  /**
   * Reserves one attempt for `key` and increments its counter before any async work happens.
   * Returns allowed=false once `maxAttempts` reservations fill the current window.
   */
  reserve(key: string, maxAttempts: number, windowMs: number): RateLimitResult {
    const now = Date.now();
    const entry = this.entries.get(key);
    if (entry && entry.resetAt <= now) this.entries.delete(key);
    const current = this.entries.get(key);

    if (!current) {
      this.makeRoom(now);
      this.entries.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    if (current.count >= maxAttempts) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      };
    }

    current.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Gives back a reservation (used for the process-wide window after a successful login). */
  release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.count -= 1;
    if (entry.count <= 0) this.entries.delete(key);
  }

  clear(key: string): void {
    this.entries.delete(key);
  }

  clearAll(): void {
    this.entries.clear();
  }

  size(): number {
    return this.entries.size;
  }

  private makeRoom(now: number): void {
    if (this.entries.size < this.maxEntries) return;

    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }

    // Still full of live entries: evict the oldest. A username rotated on every request must
    // never be able to grow this map without bound.
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}

const attempts = new AttemptWindow(MAX_KEYS);
const globalAttempts = new AttemptWindow(1);
const GLOBAL_KEY = "all";

/** Atomically reserves one attempt for `email`. Call before the async password check. */
export function reserveLoginAttempt(email: string): RateLimitResult {
  return attempts.reserve(email, MAX_LOGIN_ATTEMPTS, LOGIN_WINDOW_MS);
}

/** Atomically reserves one slot in the process-wide failure budget. */
export function reserveGlobalLoginAttempt(): RateLimitResult {
  return globalAttempts.reserve(GLOBAL_KEY, MAX_GLOBAL_LOGIN_ATTEMPTS, LOGIN_WINDOW_MS);
}

/** Gives back a process-wide reservation after a successful login (success is not a failure). */
export function releaseGlobalLoginAttempt(): void {
  globalAttempts.release(GLOBAL_KEY);
}

/** Gives back one per-email reservation (used when the global budget refuses the attempt). */
export function releaseLoginAttempt(email: string): void {
  attempts.release(email);
}

export function clearLoginFailures(email: string): void {
  attempts.clear(email);
}

/** Exposed for tests only. */
export function resetLoginRateLimitForTests(): void {
  attempts.clearAll();
  globalAttempts.clearAll();
}

/** Exposed for tests only: proves the bounded-map guarantee. */
export function loginRateLimitSizeForTests(): { users: number; global: number } {
  return { users: attempts.size(), global: globalAttempts.size() };
}
