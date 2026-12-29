import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/db";
import { HEBREW_CAPTION } from "@/server/import/test-fixtures";
import { processImportJob } from "@/server/import/pipeline";
import { createMcpToken, revokeMcpToken } from "@/server/mcp/tokens";

import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from "./route";

vi.mock("@/server/import/pipeline", () => ({
  processImportJob: vi.fn(async () => undefined),
}));

const TOKEN = "test-mcp-token-0123456789abcdef";
const APP_BASE = "https://savora.test";

const originalEnv = {
  MCP_TOKEN: process.env.MCP_TOKEN,
  MCP_USER_ID: process.env.MCP_USER_ID,
  APP_BASE_URL: process.env.APP_BASE_URL,
  RABBITMQ_URL: process.env.RABBITMQ_URL,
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

async function createRecipe(
  ownerId: string,
  title: string,
  options: {
    status?: "DRAFT" | "NEEDS_REVIEW" | "READY" | "ARCHIVED";
    ingredients?: string[];
  } = {},
): Promise<string> {
  const recipe = await prisma.recipe.create({
    data: {
      ownerId,
      title,
      status: options.status ?? "READY",
      ingredients: {
        create: (options.ingredients ?? ["קמח"]).map((name, index) => ({
          position: index,
          name,
        })),
      },
      steps: {
        create: [{ position: 0, text: "לערבב ולאפות" }],
      },
    },
    select: { id: true },
  });
  return recipe.id;
}

/** Routes the MCP client's Streamable HTTP requests straight into the Next.js route handlers. */
async function routeFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  if (request.method === "POST") return mcpPost(request);
  if (request.method === "GET") return mcpGet(request);
  if (request.method === "DELETE") return mcpDelete(request);
  return new Response("Method not allowed", { status: 405 });
}

async function connectClient(
  token: string = TOKEN,
  versionNegotiation?: "legacy" | "auto",
): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
    fetch: routeFetch,
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  const client = new Client(
    { name: "savora-mcp-test", version: "0.0.0" },
    versionNegotiation ? { versionNegotiation: { mode: versionNegotiation } } : undefined,
  );
  await client.connect(transport);
  return client;
}

function parsePayload(result: CallToolResult): Record<string, unknown> {
  const block = result.content.find((item) => item.type === "text");
  if (!block || block.type !== "text") throw new Error("Expected a text tool result");
  return JSON.parse(block.text) as Record<string, unknown>;
}

function authHeaders(): { authorization: string } {
  return { authorization: `Bearer ${TOKEN}` };
}

function rawToolListRequest(token: string): Request {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
}

async function createTokenFor(ownerId: string, label = "Muse"): Promise<string> {
  return (await createMcpToken(ownerId, label)).token;
}

beforeEach(async () => {
  await resetDatabase();
  userId = await createUser();
  process.env.MCP_TOKEN = TOKEN;
  process.env.MCP_USER_ID = userId;
  process.env.APP_BASE_URL = APP_BASE;
  delete process.env.RABBITMQ_URL;
  vi.mocked(processImportJob).mockReset();
  vi.mocked(processImportJob).mockResolvedValue(undefined);
});

afterEach(() => {
  restoreEnv("MCP_TOKEN");
  restoreEnv("MCP_USER_ID");
  restoreEnv("APP_BASE_URL");
  restoreEnv("RABBITMQ_URL");
});

describe("GET/POST/DELETE /api/mcp authentication", () => {
  it("rejects a missing or wrong bearer token", async () => {
    const missing = await mcpPost(
      new Request("http://localhost/api/mcp", { method: "POST" }),
    );
    expect(missing.status).toBe(401);

    const wrong = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: { authorization: "Bearer wrong-token-0123456789abcdef" },
      }),
    );
    expect(wrong.status).toBe(401);
  });

  it("authenticates a personal token without the env fallback", async () => {
    delete process.env.MCP_TOKEN;
    delete process.env.MCP_USER_ID;
    const created = await createMcpToken(userId, "Muse");

    const response = await mcpPost(rawToolListRequest(created.token));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("search_recipes");

    const row = await prisma.mcpToken.findUnique({ where: { id: created.id } });
    expect(row?.lastUsedAt).not.toBeNull();
  });

  it("rejects a revoked personal token", async () => {
    const created = await createMcpToken(userId, "Muse");
    await revokeMcpToken(userId, created.id);

    const response = await mcpPost(rawToolListRequest(created.token));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("rejects a personal token for a disabled account", async () => {
    const token = await createTokenFor(userId);
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });

    const response = await mcpPost(rawToolListRequest(token));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "ACCOUNT_DISABLED" } });
  });

  it("fails closed when MCP_USER_ID names no user", async () => {
    process.env.MCP_USER_ID = "missing-user";
    const response = await mcpPost(
      new Request("http://localhost/api/mcp", { method: "POST", headers: authHeaders() }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "MCP_USER_NOT_FOUND" } });
  });

  it("refuses a disabled account", async () => {
    await prisma.user.update({ where: { id: userId }, data: { disabledAt: new Date() } });
    const response = await mcpPost(
      new Request("http://localhost/api/mcp", { method: "POST", headers: authHeaders() }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "ACCOUNT_DISABLED" } });
  });
});

describe("raw Streamable HTTP", () => {
  it("answers tools/list for stateless clients", async () => {
    const response = await mcpPost(
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          ...authHeaders(),
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("search_recipes");
  });
});

describe("MCP tools", () => {
  it("serves a modern 2026-era client as well as legacy clients", async () => {
    const client = await connectClient(TOKEN, "auto");
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toContain("search_recipes");
      const result = await client.callTool({ name: "search_recipes", arguments: {} });
      expect(result.isError).toBeFalsy();
    } finally {
      await client.close();
    }
  });

  it("lists the recipe tools without exposing userId", async () => {
    const client = await connectClient();
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual([
        "approve_recipe",
        "get_recipe",
        "import_recipe",
        "record_cook",
        "restore_recipe",
        "search_recipes",
        "trash_recipe",
        "update_recipe",
      ]);
      for (const tool of tools) {
        expect(tool.inputSchema.properties ?? {}).not.toHaveProperty("userId");
      }
      expect(tools.find((tool) => tool.name === "search_recipes")?.annotations?.readOnlyHint).toBe(
        true,
      );
      expect(tools.find((tool) => tool.name === "import_recipe")?.annotations).toMatchObject({
        readOnlyHint: false,
        openWorldHint: true,
      });
    } finally {
      await client.close();
    }
  });

  it("scopes a personal token to its owner's library", async () => {
    const otherUserId = await createUser("dana");
    const ownRecipeId = await createRecipe(userId, "המתכון שלי");
    const otherRecipeId = await createRecipe(otherUserId, "המתכון של דנה");
    const token = await createTokenFor(userId);

    const client = await connectClient(token);
    try {
      const search = await client.callTool({ name: "search_recipes", arguments: {} });
      expect(search.isError).toBeFalsy();
      const items = parsePayload(search).items as Array<Record<string, unknown>>;
      expect(items.map((item) => item.id)).toEqual([ownRecipeId]);

      const foreign = await client.callTool({
        name: "get_recipe",
        arguments: { recipeId: otherRecipeId },
      });
      expect(foreign.isError).toBe(true);
      expect(parsePayload(foreign)).toMatchObject({ error: { code: "RECIPE_NOT_FOUND" } });
    } finally {
      await client.close();
    }
  });

  it("searches and reads a recipe", async () => {
    const id = await createRecipe(userId, "עוגת שוקולד", {
      ingredients: ["שוקולד מריר", "קמח"],
    });
    const client = await connectClient();
    try {
      const search = await client.callTool({
        name: "search_recipes",
        arguments: { query: "שוקולד" },
      });
      expect(search.isError).toBeFalsy();
      const searchPayload = parsePayload(search);
      expect(searchPayload.total).toBe(1);
      const items = searchPayload.items as Array<Record<string, unknown>>;
      expect(items[0]).toMatchObject({
        id,
        title: "עוגת שוקולד",
        recipeUrl: `${APP_BASE}/recipes/${id}`,
      });

      const detail = await client.callTool({
        name: "get_recipe",
        arguments: { recipeId: id },
      });
      expect(detail.isError).toBeFalsy();
      const detailPayload = parsePayload(detail);
      expect((detailPayload.recipe as Record<string, unknown>).title).toBe("עוגת שוקולד");
      expect((detailPayload.links as Record<string, unknown>).recipe).toBe(
        `${APP_BASE}/recipes/${id}`,
      );

      const missing = await client.callTool({
        name: "get_recipe",
        arguments: { recipeId: "missing-recipe" },
      });
      expect(missing.isError).toBe(true);
      expect(parsePayload(missing)).toMatchObject({ error: { code: "RECIPE_NOT_FOUND" } });
    } finally {
      await client.close();
    }
  });

  it("updates, approves, records cooking, trashes and restores a recipe", async () => {
    const id = await createRecipe(userId, "עוגת שוקולד", { status: "NEEDS_REVIEW" });
    const client = await connectClient();
    try {
      const updated = await client.callTool({
        name: "update_recipe",
        arguments: {
          recipeId: id,
          title: "עוגת תפוזים",
          folderName: "קינוחים",
          favorite: true,
          prepTimeMinutes: 15,
        },
      });
      expect(updated.isError).toBeFalsy();
      const updatedRecipe = parsePayload(updated).recipe as Record<string, unknown>;
      expect(updatedRecipe.title).toBe("עוגת תפוזים");
      expect(updatedRecipe.folder).toMatchObject({ name: "קינוחים" });
      expect(updatedRecipe.isFavorite).toBe(true);
      expect(updatedRecipe.prepTimeMinutes).toBe(15);

      const approved = await client.callTool({
        name: "approve_recipe",
        arguments: { recipeId: id },
      });
      expect(parsePayload(approved)).toMatchObject({ recipeId: id, status: "ready" });

      const cooked = await client.callTool({
        name: "record_cook",
        arguments: { recipeId: id, outcome: "SUCCESSFUL", rating: 5, notes: "טעים" },
      });
      expect(parsePayload(cooked)).toMatchObject({
        recipeId: id,
        outcome: "SUCCESSFUL",
        rating: 5,
      });

      const trashed = await client.callTool({
        name: "trash_recipe",
        arguments: { recipeId: id },
      });
      expect(parsePayload(trashed)).toMatchObject({ recipeId: id, status: "trashed" });
      const afterTrash = await client.callTool({
        name: "get_recipe",
        arguments: { recipeId: id },
      });
      expect(afterTrash.isError).toBe(true);

      const restored = await client.callTool({
        name: "restore_recipe",
        arguments: { recipeId: id },
      });
      expect(parsePayload(restored)).toMatchObject({ recipeId: id, status: "restored" });
      const afterRestore = await client.callTool({
        name: "get_recipe",
        arguments: { recipeId: id },
      });
      expect(afterRestore.isError).toBeFalsy();
    } finally {
      await client.close();
    }
  });

  it("starts an import and reports the queued status until the recipe exists", async () => {
    const client = await connectClient();
    try {
      const imported = await client.callTool({
        name: "import_recipe",
        arguments: { url: "https://www.loveandlemons.com/granola/", waitSeconds: 0 },
      });
      expect(imported.isError).toBeFalsy();
      const payload = parsePayload(imported);
      const recipeId = payload.recipeId as string;
      expect(recipeId).toBeTruthy();
      expect(payload).toMatchObject({
        status: "queued",
        recipeUrl: `${APP_BASE}/recipes/${recipeId}`,
      });

      const job = await prisma.importJob.findUnique({ where: { id: recipeId } });
      expect(job).toMatchObject({ status: "QUEUED", inputChannel: "BOT" });
      expect(processImportJob).toHaveBeenCalledWith(recipeId);

      const pending = await client.callTool({
        name: "get_recipe",
        arguments: { recipeId },
      });
      expect(pending.isError).toBeFalsy();
      expect(parsePayload(pending)).toMatchObject({ recipeId, status: "queued" });
    } finally {
      await client.close();
    }
  });

  it("waits for an import to finish when waitSeconds is set", async () => {
    vi.mocked(processImportJob).mockImplementationOnce(async (jobId: string) => {
      await prisma.recipe.create({
        data: {
          id: jobId,
          ownerId: userId,
          title: "Imported Granola",
          status: "NEEDS_REVIEW",
          ingredients: { create: [{ position: 0, name: "oats" }] },
          steps: { create: [{ position: 0, text: "bake" }] },
        },
      });
    });
    const client = await connectClient();
    try {
      const result = await client.callTool({
        name: "import_recipe",
        arguments: { url: "https://www.loveandlemons.com/granola/", waitSeconds: 2 },
      });
      expect(result.isError).toBeFalsy();
      const payload = parsePayload(result);
      expect(payload.status).toBe("completed");
      expect((payload.recipe as Record<string, unknown>).title).toBe("Imported Granola");
    } finally {
      await client.close();
    }
  });

  it("returns a tool error for an invalid import URL", async () => {
    const client = await connectClient();
    try {
      const result = await client.callTool({
        name: "import_recipe",
        arguments: { url: "not a url" },
      });
      expect(result.isError).toBe(true);
      expect(parsePayload(result)).toMatchObject({ error: { code: "INVALID_URL" } });
    } finally {
      await client.close();
    }
  });

  it("imports a recipe from pasted text without creating an import job", async () => {
    const client = await connectClient();
    try {
      const result = await client.callTool({
        name: "import_recipe",
        arguments: { text: HEBREW_CAPTION },
      });
      expect(result.isError).toBeFalsy();
      const payload = parsePayload(result);
      expect(payload.status).toBe("completed");
      const recipe = payload.recipe as Record<string, unknown>;
      expect(recipe.title).toBe("מתכון ללחמניות בשר הכי יפות וטעימות בעולם");
      expect(recipe.status).toBe("NEEDS_REVIEW");

      expect(await prisma.importJob.count()).toBe(0);
      expect(processImportJob).not.toHaveBeenCalled();
    } finally {
      await client.close();
    }
  });

  it("records the optional sourceUrl for a text import", async () => {
    const client = await connectClient();
    try {
      const result = await client.callTool({
        name: "import_recipe",
        arguments: {
          text: HEBREW_CAPTION,
          sourceUrl: "https://www.facebook.com/reel/2235307077343513",
        },
      });
      expect(result.isError).toBeFalsy();
      const recipeId = (parsePayload(result).recipe as Record<string, unknown>).id as string;

      const source = await prisma.recipeSource.findFirstOrThrow({ where: { recipeId } });
      expect(source.sourceType).toBe("COMMENT");
      expect(source.sourceUrl).toBe("https://www.facebook.com/reel/2235307077343513");
    } finally {
      await client.close();
    }
  });

  it("rejects a text import that is too short", async () => {
    const client = await connectClient();
    try {
      const result = await client.callTool({
        name: "import_recipe",
        arguments: { text: "קצר מדי" },
      });
      expect(result.isError).toBe(true);
      expect(parsePayload(result)).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    } finally {
      await client.close();
    }
  });

  it("requires exactly one of url or text", async () => {
    const client = await connectClient();
    try {
      const both = await client.callTool({
        name: "import_recipe",
        arguments: {
          url: "https://www.loveandlemons.com/granola/",
          text: HEBREW_CAPTION,
        },
      });
      expect(both.isError).toBe(true);
      expect(parsePayload(both)).toMatchObject({ error: { code: "INVALID_REQUEST" } });

      const neither = await client.callTool({ name: "import_recipe", arguments: {} });
      expect(neither.isError).toBe(true);
      expect(parsePayload(neither)).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    } finally {
      await client.close();
    }
  });
});
