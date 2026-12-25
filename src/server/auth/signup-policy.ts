const DISABLED_VALUES = new Set(["false", "0", "no", "off"]);

/**
 * Public self-service registration is open unless explicitly disabled.
 *
 * Set SIGNUP_ENABLED=false for a personal/private deployment so only the seeded admin (plus
 * accounts created by an admin) can sign in.
 */
export function isSignupEnabled(): boolean {
  const value = process.env.SIGNUP_ENABLED?.trim().toLowerCase();
  return value === undefined || value === "" || !DISABLED_VALUES.has(value);
}
