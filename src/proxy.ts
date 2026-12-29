import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE, verifySessionToken } from "@/server/auth/session-token";

/**
 * Auth gate for the signed-in area.
 *
 * Besides keeping private pages private, this preserves the deep link the user opened. A recipe
 * link sent by the Savi bot (or any bookmark) hits `/login?next=<path>` when the browser has no
 * session yet, and login sends the user back to that recipe instead of to the library.
 *
 * `/login` and `/signup` are deliberately never intercepted here. Their pages check the
 * session against the database and redirect an active user to `next`, but a token that only
 * *looks* valid (a disabled/deleted account, or a password-reset session) must still reach the
 * page. Redirecting from the edge on the signature alone would bounce `/login` -> `/` -> `/login`
 * forever. `/forgot-password` and `/reset-password` are public as well: they are the recovery
 * path for a user who cannot sign in, and the reset link in the email arrives without a session.
 * `/offline` is public too: it is the standalone reader shell cached by the service worker, and
 * it must be fetchable without a live session so it can be saved for offline use.
 *
 * API routes are excluded: they authenticate themselves (session or bot token) and must keep
 * returning JSON errors/statuses rather than HTML redirects.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/offline" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password"
  ) {
    return NextResponse.next();
  }

  const userId = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  if (userId) return NextResponse.next();

  const loginUrl = new URL("/login", request.url);
  const destination = `${pathname}${search}`;
  if (destination !== "/") loginUrl.searchParams.set("next", destination);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
