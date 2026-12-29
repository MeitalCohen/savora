import { Pool } from "pg";
import {
  appSessionUpstream,
  createMcpAuth,
  escapeHtml,
  signingKeyFromEnv,
  type AuthenticatedUserType,
  type ConsentModelType,
  type HttpRequestType,
  type IStorage,
  type McpAuthType,
  type RouteNameType,
} from "mcp-auth-server";
import { createFetchHandler } from "mcp-auth-server/lib/mcp.auth.fetch";
import { nodeSsrfGuard } from "mcp-auth-server/lib/mcp.auth.node";
import { fromPg, postgresStorage } from "mcp-auth-server/lib/mcp.auth.postgres";

import { he } from "@/lib/i18n/he";
import { logActivity } from "@/server/activity/service";
import { SESSION_COOKIE, verifySessionTokenClaims } from "@/server/auth/session-token";
import { prisma } from "@/server/db";

import {
  getAppBaseUrl,
  getMcpOAuthIssuer,
  getMcpResourceUrl,
  isMcpOAuthConfigured,
  MCP_OAUTH_SIGNING_KEY_ENV,
} from "./config";

/**
 * OAuth 2.1 authorization server for the Savora MCP endpoint.
 *
 * We use `mcp-auth-server` (an MCP-focused OAuth 2.1 server) rather than owning the protocol
 * ourselves. It runs beside Savora's existing login: the authorization flow reuses our session
 * cookie and `/login` page, and `loadActiveUser` checks the same `User` table. It stores clients,
 * pending authorizations, codes, refresh tokens, and consents in its own `mcp_oauth_*` tables in
 * the existing Postgres database. `McpToken` and the env fallback remain the non-OAuth paths.
 */

export type McpOAuthRuntime = {
  auth: McpAuthType<AuthenticatedUserType>;
  handle: (request: Request) => Promise<Response | null>;
  storage: IStorage;
  pool: Pool;
  issuer: string;
  resource: string;
  /** The PRM URL the package puts in its 401 challenge. */
  prmUrl: string;
};

const globalForMcpOAuth = globalThis as unknown as {
  __savoraMcpOAuth?: Promise<McpOAuthRuntime>;
};

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function parseEnvList(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value !== "");
}

function redirectSchemes(): string[] {
  const configured = parseEnvList("MCP_OAUTH_REDIRECT_SCHEMES");
  return configured.length > 0 ? configured : ["cursor://", "vscode://", "muse://"];
}

function allowRequest(key: string, route: RouteNameType): boolean {
  const limit = route === "register" ? 20 : 120;
  const now = Date.now();
  if (rateBuckets.size > 10_000) pruneRateBuckets(now);
  const bucketKey = `${route}:${key}`;
  const bucket = rateBuckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function pruneRateBuckets(now = Date.now()): void {
  for (const [key, bucket] of rateBuckets) {
    if (bucket.resetAt <= now) rateBuckets.delete(key);
  }
}

function readCookie(
  headers: HttpRequestType["headers"],
  name: string,
): string | undefined {
  const raw = headers.cookie;
  const header = Array.isArray(raw) ? raw.join("; ") : raw;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

async function getSignedInUser(
  request: HttpRequestType,
): Promise<AuthenticatedUserType | null> {
  const token = readCookie(request.headers, SESSION_COOKIE);
  const claims = await verifySessionTokenClaims(token);
  if (!claims) return null;

  const user = await prisma.user.findUnique({
    where: { id: claims.userId },
    select: { id: true, displayName: true, disabledAt: true, sessionVersion: true },
  });
  if (!user || user.disabledAt !== null || user.sessionVersion !== claims.sessionVersion) {
    return null;
  }
  return { id: user.id, displayName: user.displayName };
}

async function loadActiveUser(id: string): Promise<AuthenticatedUserType | null> {
  const user = await prisma.user.findFirst({
    where: { id, disabledAt: null },
    select: { id: true, displayName: true },
  });
  return user;
}

function buildSignInUrl(returnTo: string, issuer: string): string {
  try {
    const target = new URL(returnTo);
    const issuerUrl = new URL(issuer);
    if (target.origin !== issuerUrl.origin) return "/login";
    // Our login page sanitizes `next` as a path-relative destination; resume is on this origin.
    return `/login?next=${encodeURIComponent(`${target.pathname}${target.search}`)}`;
  } catch {
    return "/login";
  }
}

function renderConsentPage(model: ConsentModelType): string {
  const clientName = escapeHtml(model.clientName ?? he.oauth.consentUnknownClient);
  const product = escapeHtml(
    model.environmentLabel
      ? `${model.productName} (${model.environmentLabel})`
      : model.productName,
  );
  const target = escapeHtml(model.redirectTarget);
  const host = model.clientHost ? escapeHtml(model.clientHost) : null;
  const user = model.userDisplayName ? escapeHtml(model.userDisplayName) : null;
  const hostChip = host
    ? `<span class="host">${escapeHtml(he.oauth.consentClientHostPrefix)} ${host}</span>`
    : "";
  const signedIn = user
    ? `<p class="user">${escapeHtml(he.oauth.consentSignedInAs)} <strong>${user}</strong></p>`
    : "";
  const unverified = model.metadataDocument
    ? `<p class="muted">${escapeHtml(he.oauth.consentUnverifiedPrefix)} <strong>${escapeHtml(
        model.clientHost ?? model.clientId,
      )}</strong>.</p>`
    : "";
  const localhost = model.redirectIsLocalhost
    ? `<p class="warn">${escapeHtml(he.oauth.consentLocalhostWarning)}</p>`
    : "";
  const action = escapeHtml(model.action);
  const state = escapeHtml(model.state);

  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(he.oauth.consentTitle)} - ${product}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 1rem; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #f6efe3; color: #3d3329; }
  main { width: min(100%, 32rem); padding: 1.5rem; border: 1px solid #d8c8b3; border-radius: 1rem; background: #fffaf2; box-shadow: 0 12px 35px rgb(61 51 41 / 10%); }
  .brand { display: flex; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; font-size: .8rem; color: #756451; }
  h1 { margin: 0 0 .75rem; font-size: 1.35rem; line-height: 1.4; }
  .host { display: inline-block; margin-inline-start: .35rem; padding: .15rem .5rem; border-radius: 999px; background: #efe5d6; color: #445a3a; font-size: .75rem; vertical-align: middle; }
  p { margin: .6rem 0; line-height: 1.65; font-size: .95rem; }
  .muted { color: #756451; font-size: .85rem; }
  .warn { padding: .65rem .8rem; border-radius: .75rem; background: #fdf0d5; color: #8a5a00; font-size: .85rem; }
  .user { padding: .65rem .8rem; border-radius: .75rem; background: #e9eedd; color: #445a3a; font-size: .9rem; }
  .actions { display: flex; flex-wrap: wrap; gap: .75rem; margin-top: 1.25rem; }
  button { min-height: 2.75rem; padding: .55rem 1.1rem; border-radius: .75rem; border: 1px solid #d8c8b3; background: transparent; color: #3d3329; font: inherit; font-weight: 600; cursor: pointer; }
  button.approve { border-color: #526b46; background: #526b46; color: #fffaf2; }
  a { color: #526b46; }
</style>
</head>
<body>
<main>
  <div class="brand"><span>${product}</span><span>${escapeHtml(he.app.name)}</span></div>
  <h1>${clientName}${hostChip}<br>${escapeHtml(he.oauth.consentWantsToConnect)}</h1>
  ${signedIn}
  <p>${escapeHtml(he.oauth.consentIntro)}</p>
  ${unverified}
  ${localhost}
  <p class="muted">${escapeHtml(he.oauth.consentRedirectPrefix)} <strong>${target}</strong>.</p>
  <p class="warn">${escapeHtml(he.oauth.consentOnlyApproveOwn)}</p>
  <form method="post" action="${action}">
    <input type="hidden" name="state" value="${state}">
    <div class="actions">
      <button class="approve" type="submit" name="decision" value="approve">${escapeHtml(he.oauth.consentApprove)}</button>
      <button type="submit" name="decision" value="deny">${escapeHtml(he.oauth.consentDeny)}</button>
    </div>
  </form>
</main>
</body>
</html>`;
}

const oauthLogger = {
  info: (message: string, meta?: Record<string, unknown>) =>
    console.info("[mcp-oauth]", message, meta ?? {}),
  warn: (message: string, meta?: Record<string, unknown>) =>
    console.warn("[mcp-oauth]", message, meta ?? {}),
  error: (message: string, meta?: Record<string, unknown>) =>
    console.error("[mcp-oauth]", message, meta ?? {}),
};

function openOAuthPool(): Pool {
  const raw = (process.env.DATABASE_URL ?? "").trim();
  if (raw === "") throw new Error("DATABASE_URL is required for MCP OAuth storage.");
  return new Pool({
    connectionString: raw,
    // Serverless instances need small pools; keep OAuth storage within a couple of connections.
    max: Number(process.env.MCP_OAUTH_PG_POOL_MAX ?? 2),
  });
}

/** Wraps the package storage so a new consent is also recorded in the admin activity log. */
function withConsentActivity(base: IStorage): IStorage {
  return {
    getClient: (clientId) => base.getClient(clientId),
    saveClient: (client) => base.saveClient(client),
    savePendingAuthorization: (pending) => base.savePendingAuthorization(pending),
    getPendingAuthorization: (stateId, now) => base.getPendingAuthorization(stateId, now),
    attachUserToPendingAuthorization: (stateId, userId, now, displayName) =>
      base.attachUserToPendingAuthorization(stateId, userId, now, displayName),
    takePendingAuthorization: (stateId, filter) => base.takePendingAuthorization(stateId, filter),
    deletePendingAuthorization: (stateId) => base.deletePendingAuthorization(stateId),
    saveAuthorizationCode: (code) => base.saveAuthorizationCode(code),
    claimAuthorizationCode: (codeHash, now) => base.claimAuthorizationCode(codeHash, now),
    saveRefreshToken: (token) => base.saveRefreshToken(token),
    findRefreshToken: (tokenHash) => base.findRefreshToken(tokenHash),
    claimRefreshToken: (tokenHash, now) => base.claimRefreshToken(tokenHash, now),
    revokeRefreshTokenFamily: (familyId, now) => base.revokeRefreshTokenFamily(familyId, now),
    hasConsent: (clientId, userId) => base.hasConsent(clientId, userId),
    upsertConsent: async (consent) => {
      const hadConsent = await base.hasConsent(consent.clientId, consent.userId);
      await base.upsertConsent(consent);
      if (!hadConsent) {
        const client = await base.getClient(consent.clientId);
        await logActivity({
          userId: consent.userId,
          action: "MCP_OAUTH_AUTHORIZED",
          targetType: "oauthClient",
          targetId: consent.clientId,
          targetLabel: client?.clientName ?? clientIdLabel(consent.clientId),
        });
      }
    },
    deleteExpired: (now) => base.deleteExpired(now),
  };
}

/** CIMD clients are not stored in `mcp_oauth_clients`, so give the known Muse ones a friendly name. */
const KNOWN_CIMD_CLIENT_LABELS: Record<string, string> = {
  "https://muse.ai/oauth/client.json": "Muse",
  "https://platform.muse.ai/oauth/client-metadata.json": "Muse (connector portal)",
};

function clientIdLabel(clientId: string): string {
  const known = KNOWN_CIMD_CLIENT_LABELS[clientId];
  if (known) return known;
  try {
    return new URL(clientId).hostname;
  } catch {
    return clientId;
  }
}

async function createMcpOAuthRuntime(): Promise<McpOAuthRuntime> {
  const baseUrl = getAppBaseUrl();
  const issuer = getMcpOAuthIssuer();
  const resource = getMcpResourceUrl();
  if (!baseUrl || !issuer || !resource) {
    throw new Error("APP_BASE_URL must be a valid public http(s) URL for MCP OAuth.");
  }
  if (!isMcpOAuthConfigured()) {
    throw new Error(
      `${MCP_OAUTH_SIGNING_KEY_ENV} is not configured with a real RSA private key.`,
    );
  }

  const signingKey = signingKeyFromEnv(process.env, MCP_OAUTH_SIGNING_KEY_ENV);
  const pool = openOAuthPool();
  const baseStorage = postgresStorage(fromPg(pool));
  await baseStorage.migrate();
  const storage = withConsentActivity(baseStorage);

  const auth = createMcpAuth<AuthenticatedUserType>({
    issuer,
    resource,
    signingKey,
    storage,
    upstream: appSessionUpstream({
      getSignedInUser: (request) => getSignedInUser(request),
      signInUrl: (returnTo) => buildSignInUrl(returnTo, issuer),
    }),
    loadActiveUser,
    renderConsent: renderConsentPage,
    rateLimit: allowRequest,
    logger: oauthLogger,
    productName: "Savora",
    environmentLabel: process.env.NODE_ENV === "production" ? undefined : "Local",
    registration: { enabled: true },
    cimd: { guard: nodeSsrfGuard },
    redirects: {
      httpsHosts: parseEnvList("MCP_OAUTH_REDIRECT_HOSTS"),
      customSchemes: redirectSchemes(),
    },
  });

  const handle = createFetchHandler(auth);
  const runtime: McpOAuthRuntime = {
    auth,
    handle,
    storage,
    pool,
    issuer,
    resource,
    prmUrl: `${issuer}/.well-known/oauth-protected-resource`,
  };

  const timer = setInterval(() => {
    void auth.deleteExpired().catch((error) => {
      console.error("[mcp-oauth] cleanup failed", error);
    });
    pruneRateBuckets();
  }, 60 * 60 * 1000);
  timer.unref?.();

  return runtime;
}

export function getMcpOAuthRuntime(): Promise<McpOAuthRuntime> {
  if (!globalForMcpOAuth.__savoraMcpOAuth) {
    globalForMcpOAuth.__savoraMcpOAuth = createMcpOAuthRuntime().catch((error) => {
      delete globalForMcpOAuth.__savoraMcpOAuth;
      throw error;
    });
  }
  return globalForMcpOAuth.__savoraMcpOAuth;
}

function oauthUnavailableResponse(): Response {
  return new Response(
    JSON.stringify({
      error: "temporarily_unavailable",
      error_description: "MCP OAuth is not configured on this server.",
    }),
    {
      status: 503,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
}

function challengeResponse(prmUrl: string): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: "Authentication Required" },
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "www-authenticate": `Bearer error="invalid_token", resource_metadata="${prmUrl}"`,
      },
    },
  );
}

export type McpOAuthAuthResult =
  | {
      ok: true;
      userId: string;
      clientId: string;
      expiresAt?: number;
      claims: Record<string, unknown>;
    }
  | { ok: false; response: Response };

/**
 * Verifies an OAuth access JWT and checks that the user still consents to this client. Our own
 * resource server checks consent on every request, so revoking a connected app in settings takes
 * effect immediately even though the JWT itself has not expired.
 */
export async function authenticateMcpOAuthToken(
  headers: Headers,
): Promise<McpOAuthAuthResult> {
  let runtime: McpOAuthRuntime;
  try {
    runtime = await getMcpOAuthRuntime();
  } catch (error) {
    console.error("[mcp-oauth] runtime unavailable", error);
    return { ok: false, response: oauthUnavailableResponse() };
  }

  const headerRecord: Record<string, string> = {};
  headers.forEach((value, key) => {
    headerRecord[key] = value;
  });

  const result = await runtime.auth.authenticate(headerRecord);
  if (!("user" in result)) {
    return {
      ok: false,
      response: new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: {
          ...result.headers,
          "cache-control": "no-store",
          "access-control-allow-origin": "*",
        },
      }),
    };
  }

  const clientId =
    typeof result.claims.client_id === "string" ? result.claims.client_id : "";
  if (clientId === "" || !(await runtime.storage.hasConsent(clientId, result.user.id))) {
    return { ok: false, response: challengeResponse(runtime.prmUrl) };
  }

  return {
    ok: true,
    userId: result.user.id,
    clientId,
    expiresAt:
      typeof result.claims.exp === "number" ? result.claims.exp : undefined,
    claims: result.claims,
  };
}

function oauthPreflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "cache-control": "no-store",
    },
  });
}

function withOAuthHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  if (!headers.has("access-control-allow-origin")) {
    headers.set("access-control-allow-origin", "*");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function serveWellKnown(
  runtime: McpOAuthRuntime,
  request: Request,
  pathname: string,
): Promise<Response> {
  const original = new URL(request.url);
  const target = new URL(pathname, original.origin);
  target.search = original.search;
  const synthetic = new Request(target, {
    method: request.method === "HEAD" ? "GET" : request.method,
    headers: request.headers,
  });
  const response = await runtime.handle(synthetic);
  if (!response) {
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const finalized = withOAuthHeaders(response);
  if (request.method === "HEAD") {
    return new Response(null, { status: finalized.status, headers: finalized.headers });
  }
  return finalized;
}

/**
 * `mcp-auth-server` treats RFC 8707 `resource` as mandatory at `/authorize`. Savora has exactly one
 * resource, so default it for older MCP clients that omit the parameter; a client that sends a
 * different resource is still rejected by the package.
 */
function withDefaultResource(request: Request, runtime: McpOAuthRuntime): Request {
  if (request.method !== "GET") return request;
  const url = new URL(request.url);
  const basePath = new URL(runtime.issuer).pathname;
  if (
    url.pathname !== `${basePath}/authorize` ||
    url.searchParams.has("resource")
  ) {
    return request;
  }
  url.searchParams.set("resource", runtime.resource);
  return new Request(url, { method: "GET", headers: request.headers });
}

function headersToStringRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

/**
 * `mcp-auth-server`'s resume endpoint is single-use: once it has attached a user, a repeated
 * request fails with `unknown or already used state`. A browser (Next.js router prefetch/retry,
 * a refresh, or a link preview) can hit the same resume URL more than once. When the pending
 * authorization already belongs to the currently signed-in user, send that repeat to the
 * consent page instead of failing, so the approval step can still complete.
 */
async function continueResumedAuthorization(
  request: Request,
  runtime: McpOAuthRuntime,
): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const url = new URL(request.url);
  const basePath = new URL(runtime.issuer).pathname;
  if (url.pathname !== `${basePath}/oauth/resume`) return null;

  const stateId = url.searchParams.get("state");
  if (!stateId) return null;

  const pending = await runtime.storage.getPendingAuthorization(stateId, new Date());
  if (!pending?.userId) return null;

  const signedIn = await getSignedInUser({
    method: request.method,
    path: url.pathname,
    query: {},
    headers: headersToStringRecord(request.headers),
  });
  if (signedIn?.id !== pending.userId) return null;

  return new Response(null, {
    status: 302,
    headers: {
      location: `${runtime.issuer}/oauth/consent?state=${encodeURIComponent(stateId)}`,
    },
  });
}

/**
 * Handles the package's routes under `/api/mcp-auth/*`. The package's challenge points at
 * `${issuer}/.well-known/oauth-protected-resource`; that path is not in its own route table, so
 * it is mapped to the root protected-resource metadata route here.
 */
export async function handleMcpOAuthRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return oauthPreflightResponse();

  let runtime: McpOAuthRuntime;
  try {
    runtime = await getMcpOAuthRuntime();
  } catch (error) {
    console.error("[mcp-oauth] runtime unavailable", error);
    return oauthUnavailableResponse();
  }

  const pathname = new URL(request.url).pathname;
  if (pathname === new URL(runtime.prmUrl).pathname) {
    return serveWellKnown(runtime, request, "/.well-known/oauth-protected-resource");
  }

  const resumed = await continueResumedAuthorization(request, runtime);
  if (resumed) return withOAuthHeaders(resumed);

  const response = await runtime.handle(withDefaultResource(request, runtime));
  if (!response) {
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  }
  return withOAuthHeaders(response);
}

/** Reconstructs the origin-root `/.well-known/*` path from `/api/well-known/*`. */
export async function handleMcpOAuthWellKnownRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return oauthPreflightResponse();

  let runtime: McpOAuthRuntime;
  try {
    runtime = await getMcpOAuthRuntime();
  } catch (error) {
    console.error("[mcp-oauth] runtime unavailable", error);
    return oauthUnavailableResponse();
  }

  const url = new URL(request.url);
  // Depending on the Next.js routing layer, the handler can see either the rewritten
  // `/api/well-known/...` path or the original `/.well-known/...` path. Accept both.
  const prefix = url.pathname.startsWith("/api/well-known")
    ? "/api/well-known"
    : url.pathname.startsWith("/.well-known")
      ? "/.well-known"
      : "";
  const suffix = prefix === "" ? "" : url.pathname.slice(prefix.length);
  return serveWellKnown(runtime, request, `/.well-known${suffix === "" ? "/" : suffix}`);
}

export type OAuthConsentSummary = {
  clientId: string;
  clientName: string;
  createdAt: Date;
};

export async function listOAuthConsents(userId: string): Promise<OAuthConsentSummary[]> {
  let runtime: McpOAuthRuntime;
  try {
    runtime = await getMcpOAuthRuntime();
  } catch {
    return [];
  }

  const result = await runtime.pool.query<{
    clientId: string;
    createdAt: string;
    clientName: string | null;
  }>(
    `SELECT c.client_id AS "clientId", c.created_at AS "createdAt", cl.client_name AS "clientName"
     FROM mcp_oauth_consents c
     LEFT JOIN mcp_oauth_clients cl ON cl.client_id = c.client_id
     WHERE c.user_id = $1
     ORDER BY c.created_at DESC`,
    [userId],
  );

  return result.rows.map((row) => ({
    clientId: row.clientId,
    clientName: row.clientName ?? clientIdLabel(row.clientId),
    // Postgres BIGINT (epoch milliseconds) arrives as a string from node-postgres.
    createdAt: new Date(Number(row.createdAt)),
  }));
}

export type RevokeOAuthConsentResult = {
  clientName: string;
  revoked: boolean;
};

/** Removes a user's consent and revokes its refresh tokens. Access JWTs are rejected by our
 * consent check in `authenticateMcpOAuthToken`, so the revocation is immediate. */
export async function revokeOAuthConsent(
  userId: string,
  clientId: string,
): Promise<RevokeOAuthConsentResult> {
  const runtime = await getMcpOAuthRuntime();
  const client = await runtime.storage.getClient(clientId);
  const clientName = client?.clientName ?? clientIdLabel(clientId);

  const now = Date.now();
  const dbClient = await runtime.pool.connect();
  try {
    await dbClient.query("BEGIN");
    const deleted = await dbClient.query(
      `DELETE FROM mcp_oauth_consents WHERE client_id = $1 AND user_id = $2`,
      [clientId, userId],
    );
    await dbClient.query(
      `UPDATE mcp_oauth_refresh_tokens
       SET revoked_at = $1
       WHERE client_id = $2 AND user_id = $3 AND revoked_at IS NULL`,
      [now, clientId, userId],
    );
    await dbClient.query("COMMIT");
    return { clientName, revoked: (deleted.rowCount ?? 0) > 0 };
  } catch (error) {
    await dbClient.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    dbClient.release();
  }
}
