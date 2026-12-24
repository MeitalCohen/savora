import { SignJWT, jwtVerify } from "jose";

import { isPlaceholderSecret } from "./secret";

/**
 * Session token helpers with no Next.js imports, so they can be unit tested directly.
 * The cookie plumbing lives in `session.ts`.
 */
const ALGORITHM = "HS256";
const SESSION_VERSION_CLAIM = "sv";
export const SESSION_COOKIE = "rl_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type SessionClaims = {
  userId: string;
  /** Mirrors `User.sessionVersion`; a mismatch means the session was revoked. */
  sessionVersion: number;
};

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32 || isPlaceholderSecret(secret)) {
    throw new Error(
      "AUTH_SECRET must be a real random value of at least 32 characters, not the .env.example placeholder (generate one with: openssl rand -base64 32).",
    );
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  userId: string,
  sessionVersion: number = 0,
): Promise<string> {
  return new SignJWT({ [SESSION_VERSION_CLAIM]: sessionVersion })
    .setProtectedHeader({ alg: ALGORITHM })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS)
    .sign(secretKey());
}

/** Returns the user id and session version, or null for anything invalid/expired/tampered. */
export async function verifySessionTokenClaims(
  token: string | undefined | null,
): Promise<SessionClaims | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: [ALGORITHM] });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;

    const rawVersion = payload[SESSION_VERSION_CLAIM];
    const sessionVersion =
      typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion >= 0
        ? rawVersion
        : 0;
    return { userId: payload.sub, sessionVersion };
  } catch {
    return null;
  }
}

/** Returns the user id, or null for anything invalid/expired/tampered. */
export async function verifySessionToken(token: string | undefined | null): Promise<string | null> {
  const claims = await verifySessionTokenClaims(token);
  return claims?.userId ?? null;
}
