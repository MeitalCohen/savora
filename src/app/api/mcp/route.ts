import { createMcpHandler, type AuthInfo } from "@modelcontextprotocol/server";
import { after } from "next/server";

import { apiError, appBaseUrl } from "@/server/bot-api/http";
import { botUserActive, botUserExists } from "@/server/bot-api/service";
import {
  authenticateMcpRequest,
  MCP_USER_ID_ENV,
  readMcpBearerToken,
} from "@/server/mcp/auth";
import { getMcpResourceUrl, isMcpOAuthConfigured, MCP_SCOPE } from "@/server/mcp/config";
import { authenticateMcpOAuthToken } from "@/server/mcp/oauth";
import { createSavoraMcpServer } from "@/server/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Runs work after the HTTP response (Next's `after`). In a Next.js request context this keeps the
 * import pipeline alive after a tool result; outside one (in-process tests) it simply runs now.
 */
function scheduleBackground(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task().catch((error: unknown) => {
      console.error("[mcp] background task failed", error);
    });
  }
}

/**
 * Streamable HTTP MCP endpoint for Meta Muse / any MCP client.
 *
 * The authenticated owner comes from `authInfo.extra.userId`: personal tokens and the optional
 * env fallback identify the user directly, while OAuth access JWTs come from `mcp-auth-server`.
 * The handler supports modern (2026-07-28) and stateless 2025-era MCP clients.
 */
const handler = createMcpHandler(
  (context) => {
    const userId = context.authInfo?.extra?.userId;
    if (typeof userId !== "string" || userId === "") {
      throw new Error("MCP request is missing an authenticated user.");
    }
    return createSavoraMcpServer({
      userId,
      baseUrl: appBaseUrl(context.requestInfo),
      scheduleBackground,
    });
  },
  {
    onerror: (error) => console.error("[mcp] request failed", error),
  },
);

async function handle(request: Request): Promise<Response> {
  const personal = await authenticateMcpRequest(request.headers);
  if (personal.ok) {
    if (!(await botUserExists(personal.userId))) {
      const message =
        personal.source === "env"
          ? `${MCP_USER_ID_ENV} does not match an existing Savora user.`
          : "The Savora user for this token no longer exists.";
      return apiError(503, "MCP_USER_NOT_FOUND", message);
    }
    if (!(await botUserActive(personal.userId))) {
      return apiError(403, "ACCOUNT_DISABLED", "The Savora account for this token is disabled.");
    }

    return handler.fetch(request, {
      authInfo: {
        token: personal.token,
        clientId: personal.source === "token" ? "personal-token" : "env-fallback",
        scopes: [MCP_SCOPE],
        extra: { userId: personal.userId, source: personal.source },
      },
    });
  }

  // No OAuth configuration means there is no discovery challenge to offer; keep the old 401.
  if (!isMcpOAuthConfigured()) {
    return apiError(401, personal.code, personal.message);
  }

  const oauth = await authenticateMcpOAuthToken(request.headers);
  if (!oauth.ok) return oauth.response;

  const resource = getMcpResourceUrl();
  const bearer = readMcpBearerToken(request.headers) ?? "";
  const authInfo: AuthInfo = {
    token: bearer,
    clientId: oauth.clientId,
    scopes: [MCP_SCOPE],
    ...(oauth.expiresAt === undefined ? {} : { expiresAt: oauth.expiresAt }),
    ...(resource === null ? {} : { resource: new URL(resource) }),
    extra: { userId: oauth.userId, source: "oauth" },
  };
  return handler.fetch(request, { authInfo });
}

export async function GET(request: Request): Promise<Response> {
  return handle(request);
}

export async function POST(request: Request): Promise<Response> {
  return handle(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handle(request);
}
