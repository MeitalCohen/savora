import { McpServer } from "@modelcontextprotocol/server";

import { registerRecipeTools, type McpServerDeps } from "./tools";

/** Builds a fresh MCP server instance for one authenticated request. */
export function createSavoraMcpServer(deps: McpServerDeps): McpServer {
  const server = new McpServer({
    name: "savora",
    title: "Savora Recipe Library",
    version: "0.1.0",
    description:
      "Search, import, and manage recipes in a personal Savora recipe library.",
  });
  registerRecipeTools(server, deps);
  return server;
}
