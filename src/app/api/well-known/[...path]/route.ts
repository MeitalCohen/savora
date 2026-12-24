import { handleMcpOAuthWellKnownRequest } from "@/server/mcp/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return handleMcpOAuthWellKnownRequest(request);
}

export async function HEAD(request: Request): Promise<Response> {
  return handleMcpOAuthWellKnownRequest(request);
}

export async function OPTIONS(request: Request): Promise<Response> {
  return handleMcpOAuthWellKnownRequest(request);
}
