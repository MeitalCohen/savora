import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { SESSION_COOKIE, signSessionToken } from "@/server/auth/session-token";
import { prisma } from "@/server/db";
import { getMcpOAuthRuntime, listOAuthConsents, revokeOAuthConsent } from "@/server/mcp/oauth";
import { createMcpToken } from "@/server/mcp/tokens";

import { POST as mcpPost } from "../mcp/route";
import { GET as wellKnownGet } from "../well-known/[...path]/route";
import { GET as oauthGet, POST as oauthPost } from "./[...path]/route";

const APP_BASE = "https://savora.test";
const RESOURCE = `${APP_BASE}/api/mcp`;
const ISSUER = `${APP_BASE}/api/mcp-auth`;

const originalEnv = {
  APP_BASE_URL: process.env.APP_BASE_URL,
  MCP_OAUTH_SIGNING_KEY: process.env.MCP_OAUTH_SIGNING_KEY,
  MCP_OAUTH_REDIRECT_HOSTS: process.env.MCP_OAUTH_REDIRECT_HOSTS,
  MCP_OAUTH_REDIRECT_SCHEMES: process.env.MCP_OAUTH_REDIRECT_SCHEMES,
  MCP_TOKEN: process.env.MCP_TOKEN,
  MCP_USER_ID: process.env.MCP_USER_ID,
};

let userId: string;

function restoreEnv(name: keyof typeof originalEnv): void {
  const value = originalEnv[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function resetDatabase(): Promise<void> {
  await prisma.botImportEvent.deleteMany();
  await prisma.botImportRequest.deleteMany();
  await prisma.botSession.deleteMany();
  await prisma.botLinkCode.deleteMany();
  await prisma.botChat.deleteMany();
  await prisma.issueReportMessage.deleteMany();
  await prisma.issueReport.deleteMany();
  await prisma.shoppingListItem.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.conversationCandidate.deleteMany();
  await prisma.conversationImport.deleteMany();
  await prisma.aiUsageEvent.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.categoryShare.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.recipeCategory.deleteMany();
  await prisma.mcpToken.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.user.deleteMany();
}

async function resetOAuthTables(): Promise<void> {
  const runtime = await getMcpOAuthRuntime();
  await runtime.pool.query("DELETE FROM mcp_oauth_consents");
  await runtime.pool.query("DELETE FROM mcp_oauth_refresh_tokens");
  await runtime.pool.query("DELETE FROM mcp_oauth_authorization_codes");
  await runtime.pool.query("DELETE FROM mcp_oauth_pending_authorizations");
  await runtime.pool.query("DELETE FROM mcp_oauth_clients");
}

async function createUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: {
      username,
      email: `${username}@example.com`,
      displayName: username,
      passwordHash: "scrypt$test",
    },
    select: { id: true },
  });
  return user.id;
}

async function createRecipe(ownerId: string, title: string): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: "READY",
      ingredients: { create: [{ position: 0, name: "קמח" }] },
      steps: { create: [{ position: 0, text: "לערבב ולאפות" }] },
    },
    select: { id: true },
  });
  return recipe.id;
}

async function sessionCookie(ownerId: string): Promise<string> {
  return `${SESSION_COOKIE}=${await signSessionToken(ownerId, 0)}`;
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
  };
}

async function registerClient(
  redirectUri = "http://127.0.0.1:34567/callback",
  clientName = "Muse Test",
): Promise<{ clientId: string; redirectUri: string }> {
  const response = await oauthPost(
    new Request(`${ISSUER}/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: clientName,
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
      }),
    }),
  );
  expect(response.status).toBe(201);
  const body = (await response.json()) as { client_id: string };
  return { clientId: body.client_id, redirectUri };
}

async function authorize(input: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
  cookie?: string;
}): Promise<Response> {
  const url = new URL(`${ISSUER}/authorize`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", input.state);
  url.searchParams.set("resource", RESOURCE);
  return oauthGet(
    new Request(url, {
      headers: input.cookie ? { cookie: input.cookie } : {},
    }),
  );
}

async function submitConsent(
  stateId: string,
  decision: "approve" | "deny",
  cookie: string,
): Promise<Response> {
  return oauthPost(
    new Request(`${ISSUER}/oauth/consent`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie,
      },
      body: new URLSearchParams({ state: stateId, decision }).toString(),
    }),
  );
}

async function exchangeCode(input: {
  code: string;
  verifier: string;
  redirectUri: string;
  clientId: string;
}): Promise<Response> {
  return oauthPost(
    new Request(`${ISSUER}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        code_verifier: input.verifier,
        client_id: input.clientId,
        resource: RESOURCE,
      }).toString(),
    }),
  );
}

type Tokens = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
};

type Flow = {
  clientId: string;
  redirectUri: string;
  cookie: string;
  tokens: Tokens;
};

async function completeFlow(ownerId = userId): Promise<Flow> {
  const cookie = await sessionCookie(ownerId);
  const { clientId, redirectUri } = await registerClient();
  const { verifier, challenge } = pkce();
  const authResponse = await authorize({
    clientId,
    redirectUri,
    challenge,
    state: "flow-state",
    cookie,
  });
  expect(authResponse.status).toBe(302);
  const consentUrl = new URL(authResponse.headers.get("location") ?? "");
  const stateId = consentUrl.searchParams.get("state");
  expect(stateId).toBeTruthy();

  const consentResponse = await submitConsent(stateId!, "approve", cookie);
  expect(consentResponse.status).toBe(302);
  const callback = new URL(consentResponse.headers.get("location") ?? "");
  const code = callback.searchParams.get("code");
  expect(code).toBeTruthy();

  const tokenResponse = await exchangeCode({
    code: code!,
    verifier,
    redirectUri,
    clientId,
  });
  expect(tokenResponse.status).toBe(200);
  return {
    clientId,
    redirectUri,
    cookie,
    tokens: (await tokenResponse.json()) as Tokens,
  };
}

function mcpRequest(
  authorization: string | null,
  body: Record<string, unknown>,
): Request {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(authorization ? { authorization } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeAll(() => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.APP_BASE_URL = APP_BASE;
  process.env.MCP_OAUTH_SIGNING_KEY = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString()
    .replace(/\n/g, "\\n");
  process.env.MCP_OAUTH_REDIRECT_HOSTS = "agent.meta.ai";
  delete process.env.MCP_OAUTH_REDIRECT_SCHEMES;
  delete process.env.MCP_TOKEN;
  delete process.env.MCP_USER_ID;
});

afterAll(() => {
  for (const name of Object.keys(originalEnv) as Array<keyof typeof originalEnv>) {
    restoreEnv(name);
  }
});

beforeEach(async () => {
  await resetOAuthTables();
  await resetDatabase();
  userId = await createUser();
});

describe("MCP OAuth discovery", () => {
  it("serves protected-resource and authorization-server metadata at the origin root", async () => {
    const prmResponse = await wellKnownGet(
      new Request(`${APP_BASE}/api/well-known/oauth-protected-resource`),
    );
    expect(prmResponse.status).toBe(200);
    const prm = (await prmResponse.json()) as {
      resource: string;
      authorization_servers: string[];
      bearer_methods_supported: string[];
    };
    expect(prm.resource).toBe(RESOURCE);
    expect(prm.authorization_servers).toEqual([ISSUER]);
    expect(prm.bearer_methods_supported).toEqual(["header"]);

    // The package's 401 challenge points at this issuer-prefixed PRM URL.
    const challengePrmResponse = await oauthGet(
      new Request(`${ISSUER}/.well-known/oauth-protected-resource`),
    );
    expect(challengePrmResponse.status).toBe(200);
    expect(await challengePrmResponse.json()).toEqual(prm);

    const asResponse = await wellKnownGet(
      new Request(`${APP_BASE}/api/well-known/oauth-authorization-server/api/mcp-auth`),
    );
    expect(asResponse.status).toBe(200);
    const metadata = (await asResponse.json()) as Record<string, unknown>;
    expect(metadata.issuer).toBe(ISSUER);
    expect(metadata.authorization_endpoint).toBe(`${ISSUER}/authorize`);
    expect(metadata.token_endpoint).toBe(`${ISSUER}/token`);
    expect(metadata.registration_endpoint).toBe(`${ISSUER}/register`);
    expect(metadata.revocation_endpoint).toBe(`${ISSUER}/revoke`);
    expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
    expect(metadata.client_id_metadata_document_supported).toBe(true);
  });

  it("returns a discovery challenge when the MCP endpoint has no valid token", async () => {
    const response = await mcpPost(
      mcpRequest(null, { jsonrpc: "2.0", id: 1, method: "tools/list" }),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${ISSUER}/.well-known/oauth-protected-resource"`,
    );
  });
});

describe("MCP OAuth authorization flow", () => {
  it("redirects an unauthenticated client to the Savora login page", async () => {
    const { clientId, redirectUri } = await registerClient();
    const { challenge } = pkce();
    const response = await authorize({
      clientId,
      redirectUri,
      challenge,
      state: "login-test",
    });
    expect(response.status).toBe(302);
    const location = response.headers.get("location");
    expect(location).toMatch(/^\/login\?next=/);
    const next = new URL(location!, APP_BASE).searchParams.get("next");
    expect(next).toMatch(/^\/api\/mcp-auth\/oauth\/resume\?state=/);
  });

  it("keeps the consent flow working when the post-login resume URL is requested twice", async () => {
    const cookie = await sessionCookie(userId);
    const { clientId, redirectUri } = await registerClient();
    const { challenge } = pkce();
    const authResponse = await authorize({
      clientId,
      redirectUri,
      challenge,
      state: "resume-replay",
    });
    expect(authResponse.status).toBe(302);
    const loginUrl = new URL(authResponse.headers.get("location") ?? "", APP_BASE);
    expect(loginUrl.pathname).toBe("/login");
    const next = loginUrl.searchParams.get("next");
    expect(next).toMatch(/^\/api\/mcp-auth\/oauth\/resume\?state=/);
    const resumeUrl = new URL(next!, APP_BASE);

    const firstResume = await oauthGet(new Request(resumeUrl, { headers: { cookie } }));
    expect(firstResume.status).toBe(302);
    const consentUrl = new URL(firstResume.headers.get("location") ?? "");
    expect(consentUrl.pathname).toBe("/api/mcp-auth/oauth/consent");
    const stateId = consentUrl.searchParams.get("state");
    expect(stateId).toBeTruthy();

    // Next.js (or a browser refresh/retry) can request the same one-shot URL more than once.
    const replay = await oauthGet(new Request(resumeUrl, { headers: { cookie } }));
    expect(replay.status).toBe(302);
    const replayConsent = new URL(replay.headers.get("location") ?? "");
    expect(replayConsent.pathname).toBe("/api/mcp-auth/oauth/consent");
    expect(replayConsent.searchParams.get("state")).toBe(stateId);

    const approval = await submitConsent(stateId!, "approve", cookie);
    expect(approval.status).toBe(302);
    const callback = new URL(approval.headers.get("location") ?? "");
    expect(callback.searchParams.get("code")).toBeTruthy();
  });

  it("signs the user in through their existing session, records consent, and issues usable MCP tokens", async () => {
    const cookie = await sessionCookie(userId);
    const { clientId, redirectUri } = await registerClient();
    const { verifier, challenge } = pkce();
    const state = "consent-state";

    const authResponse = await authorize({
      clientId,
      redirectUri,
      challenge,
      state,
      cookie,
    });
    expect(authResponse.status).toBe(302);
    const consentUrl = new URL(authResponse.headers.get("location") ?? "");
    expect(consentUrl.pathname).toBe("/api/mcp-auth/oauth/consent");
    const stateId = consentUrl.searchParams.get("state");
    expect(stateId).toBeTruthy();

    const consentPage = await oauthGet(
      new Request(consentUrl, { headers: { cookie } }),
    );
    expect(consentPage.status).toBe(200);
    const html = await consentPage.text();
    expect(html).toContain("Muse Test");
    expect(html).toContain("אישור החיבור");
    expect(html).toContain("ביטול");

    const consentResponse = await submitConsent(stateId!, "approve", cookie);
    expect(consentResponse.status).toBe(302);
    const callback = new URL(consentResponse.headers.get("location") ?? "");
    expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri);
    expect(callback.searchParams.get("state")).toBe(state);
    expect(callback.searchParams.get("iss")).toBe(ISSUER);
    const code = callback.searchParams.get("code");
    expect(code).toBeTruthy();

    const tokenResponse = await exchangeCode({
      code: code!,
      verifier,
      redirectUri,
      clientId,
    });
    expect(tokenResponse.status).toBe(200);
    const tokens = (await tokenResponse.json()) as Tokens;
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.access_token.split(".")).toHaveLength(3);
    expect(tokens.refresh_token).toBeTruthy();

    const consents = await listOAuthConsents(userId);
    expect(consents).toEqual([
      expect.objectContaining({ clientId, clientName: "Muse Test" }),
    ]);

    const recipeId = await createRecipe(userId, "עוגת שוקולד");
    const mcpResponse = await mcpPost(
      mcpRequest(`Bearer ${tokens.access_token}`, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_recipe", arguments: { recipeId } },
      }),
    );
    expect(mcpResponse.status).toBe(200);
    expect(await mcpResponse.text()).toContain("עוגת שוקולד");
  });

  it("defaults the single resource when an older client omits the resource indicator", async () => {
    const cookie = await sessionCookie(userId);
    const { clientId, redirectUri } = await registerClient();
    const { challenge } = pkce();
    const url = new URL(`${ISSUER}/authorize`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", "no-resource");

    const response = await oauthGet(new Request(url, { headers: { cookie } }));
    expect(response.status).toBe(302);
    const consent = new URL(response.headers.get("location") ?? "");
    expect(consent.pathname).toBe("/api/mcp-auth/oauth/consent");
  });

  it("does not grant consent when the user denies", async () => {
    const cookie = await sessionCookie(userId);
    const { clientId, redirectUri } = await registerClient();
    const { challenge } = pkce();
    const authResponse = await authorize({
      clientId,
      redirectUri,
      challenge,
      state: "deny-state",
      cookie,
    });
    expect(authResponse.status).toBe(302);
    const consentUrl = new URL(authResponse.headers.get("location") ?? "");
    const stateId = consentUrl.searchParams.get("state");
    expect(stateId).toBeTruthy();

    const denyResponse = await submitConsent(stateId!, "deny", cookie);
    expect(denyResponse.status).toBe(302);
    const callback = new URL(denyResponse.headers.get("location") ?? "");
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(await listOAuthConsents(userId)).toEqual([]);
  });

  it("keeps personal MCP tokens working when OAuth is enabled", async () => {
    const created = await createMcpToken(userId, "Still works");
    const response = await mcpPost(
      mcpRequest(`Bearer ${created.token}`, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/list",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("search_recipes");
  });
});

describe("MCP OAuth token lifecycle", () => {
  it("rotates refresh tokens and rejects a replayed refresh token", async () => {
    const flow = await completeFlow();
    const refreshResponse = await oauthPost(
      new Request(`${ISSUER}/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: flow.tokens.refresh_token,
          client_id: flow.clientId,
        }).toString(),
      }),
    );
    expect(refreshResponse.status).toBe(200);
    const rotated = (await refreshResponse.json()) as Tokens;
    expect(rotated.access_token).not.toBe(flow.tokens.access_token);
    expect(rotated.refresh_token).not.toBe(flow.tokens.refresh_token);

    const replayResponse = await oauthPost(
      new Request(`${ISSUER}/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: flow.tokens.refresh_token,
          client_id: flow.clientId,
        }).toString(),
      }),
    );
    expect(replayResponse.status).toBe(400);
    expect((await replayResponse.json()) as { error: string }).toMatchObject({
      error: "invalid_grant",
    });
  });

  it("rejects an existing access token immediately after the user revokes the app", async () => {
    const flow = await completeFlow();
    const result = await revokeOAuthConsent(userId, flow.clientId);
    expect(result).toEqual({ clientName: "Muse Test", revoked: true });
    expect(await listOAuthConsents(userId)).toEqual([]);

    const response = await mcpPost(
      mcpRequest(`Bearer ${flow.tokens.access_token}`, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/list",
      }),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${ISSUER}/.well-known/oauth-protected-resource"`,
    );
  });
});

describe("MCP OAuth dynamic client registration", () => {
  it("only allows HTTPS redirect hosts configured in MCP_OAUTH_REDIRECT_HOSTS", async () => {
    const allowed = await oauthPost(
      new Request(`${ISSUER}/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Muse",
          redirect_uris: ["https://agent.meta.ai/api/hatch/oauth/callback"],
        }),
      }),
    );
    expect(allowed.status).toBe(201);

    const rejected = await oauthPost(
      new Request(`${ISSUER}/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Other client",
          redirect_uris: ["https://other.example/callback"],
        }),
      }),
    );
    expect(rejected.status).toBe(400);
    expect((await rejected.json()) as { error: string }).toMatchObject({
      error: "invalid_redirect_uri",
    });
  });
});
