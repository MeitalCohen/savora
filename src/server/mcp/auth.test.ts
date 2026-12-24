import { describe, expect, it, vi } from "vitest";

import {
  authenticateEnvMcpToken,
  authenticateMcpRequest,
  MCP_TOKEN_ENV,
  MCP_USER_ID_ENV,
  readMcpBearerToken,
} from "./auth";

const ENV_TOKEN = "test-env-mcp-token-0123456789abcdef";
const PERSONAL_TOKEN = "savora_mcp_personal-token-value-0123456789";
const USER_ID = "cmx0user0123456789abcdef";

function env(overrides: Record<string, string | undefined> = {}) {
  return {
    [MCP_TOKEN_ENV]: ENV_TOKEN,
    [MCP_USER_ID_ENV]: USER_ID,
    ...overrides,
  };
}

function authHeader(token: string): Headers {
  return new Headers({ authorization: `Bearer ${token}` });
}

describe("readMcpBearerToken", () => {
  it("reads a bearer token case-insensitively and trims it", () => {
    expect(readMcpBearerToken(new Headers({ authorization: `bEaReR   ${ENV_TOKEN}  ` }))).toBe(
      ENV_TOKEN,
    );
  });

  it("ignores other schemes and the bot API header", () => {
    expect(readMcpBearerToken(new Headers({ authorization: "Basic abc" }))).toBeNull();
    expect(readMcpBearerToken(new Headers({ "x-bot-token": ENV_TOKEN }))).toBeNull();
    expect(readMcpBearerToken(new Headers())).toBeNull();
  });
});

describe("authenticateEnvMcpToken", () => {
  it("accepts a matching env token and configured user", () => {
    expect(authenticateEnvMcpToken(ENV_TOKEN, env())).toEqual({ userId: USER_ID });
  });

  it("rejects a wrong token", () => {
    expect(authenticateEnvMcpToken(`${ENV_TOKEN}-wrong`, env())).toBeNull();
  });

  it("ignores missing, too-short, or placeholder tokens", () => {
    expect(authenticateEnvMcpToken(ENV_TOKEN, env({ [MCP_TOKEN_ENV]: undefined }))).toBeNull();
    expect(authenticateEnvMcpToken("short", env({ [MCP_TOKEN_ENV]: "short" }))).toBeNull();
    expect(
      authenticateEnvMcpToken(
        "replace-me-with-openssl-rand-base64-32",
        env({ [MCP_TOKEN_ENV]: "replace-me-with-openssl-rand-base64-32" }),
      ),
    ).toBeNull();
  });

  it("requires a real MCP_USER_ID", () => {
    expect(authenticateEnvMcpToken(ENV_TOKEN, env({ [MCP_USER_ID_ENV]: "   " }))).toBeNull();
    expect(
      authenticateEnvMcpToken(
        ENV_TOKEN,
        env({ [MCP_USER_ID_ENV]: "replace-me-with-the-savora-user-id" }),
      ),
    ).toBeNull();
  });
});

describe("authenticateMcpRequest", () => {
  it("rejects a missing token", async () => {
    const result = await authenticateMcpRequest(new Headers(), { env: env() });
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("resolves a personal token through the database resolver", async () => {
    const resolver = vi.fn(async () => ({ userId: USER_ID }));
    const result = await authenticateMcpRequest(authHeader(PERSONAL_TOKEN), {
      env: env({ [MCP_TOKEN_ENV]: undefined }),
      resolveUserToken: resolver,
    });
    expect(result).toEqual({
      ok: true,
      token: PERSONAL_TOKEN,
      userId: USER_ID,
      source: "token",
    });
    expect(resolver).toHaveBeenCalledWith(PERSONAL_TOKEN);
  });

  it("rejects an unknown personal token", async () => {
    const resolver = vi.fn(async () => null);
    const result = await authenticateMcpRequest(authHeader(PERSONAL_TOKEN), {
      env: env({ [MCP_TOKEN_ENV]: undefined }),
      resolveUserToken: resolver,
    });
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("falls back to the env token for a non-personal token", async () => {
    const resolver = vi.fn(async () => ({ userId: USER_ID }));
    const result = await authenticateMcpRequest(authHeader(ENV_TOKEN), {
      env: env(),
      resolveUserToken: resolver,
    });
    expect(result).toEqual({
      ok: true,
      token: ENV_TOKEN,
      userId: USER_ID,
      source: "env",
    });
    expect(resolver).not.toHaveBeenCalled();
  });

  it("prefers a database token over the env fallback", async () => {
    const resolver = vi.fn(async () => ({ userId: "cmx0other0123456789abcdef" }));
    const result = await authenticateMcpRequest(authHeader(PERSONAL_TOKEN), {
      env: env({ [MCP_TOKEN_ENV]: PERSONAL_TOKEN }),
      resolveUserToken: resolver,
    });
    expect(result).toEqual({
      ok: true,
      token: PERSONAL_TOKEN,
      userId: "cmx0other0123456789abcdef",
      source: "token",
    });
  });

  it("rejects a personal-looking token that matches neither source", async () => {
    const result = await authenticateMcpRequest(authHeader(PERSONAL_TOKEN), {
      env: env(),
      resolveUserToken: async () => null,
    });
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });
});
