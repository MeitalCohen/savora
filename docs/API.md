# Savora HTTP API — endpoint inventory

**Last updated:** 2026-12-24

This is the complete list of HTTP endpoints Savora exposes today, who calls each one, and a brief
explanation of what it does. The detailed bot reference (request/response examples, events format,
delivery semantics) lives in [`docs/bot/api.md`](bot/api.md).

- Base URL: `APP_BASE_URL` (for example `https://recipes.example.com`).
- Bot endpoints: everything under `/api/bots/*`.
- Auth for bot endpoints: `Authorization: Bearer <BOT_API_TOKEN>` (or `X-Bot-Token: <token>`).
  The token must be at least 24 characters; if it is missing or a placeholder the API answers
  `503 BOT_API_NOT_CONFIGURED`.
- Owner scope: every data endpoint under `/api/bots/*` requires `userId` (or `user_id`), in the
  query string or JSON body. A missing id is `400`, an unknown user `404 USER_NOT_FOUND`, and a
  disabled account `403 ACCOUNT_DISABLED`.
- Errors are JSON: `{ "error": { "code": "...", "message": "..." } }`, with optional extra fields.
- All responses are `cache-control: no-store`.
- The product calls recipe groups **folders**. The API always uses `folder` / `folderId` /
  `folderName` — never `category`.

## Who uses the API

| Consumer | How it talks to Savora | Uses |
| --- | --- | --- |
| **Meta Muse / MCP clients** | Remote MCP over Streamable HTTP at `${APP_BASE_URL}/api/mcp` (OAuth 2.1 sign-in with the existing Savora account; personal tokens from Settings → Muse (MCP) as a fallback; optional `MCP_TOKEN` + `MCP_USER_ID`) | Recipe tools: import, search, get, edit, approve, cook, trash/restore. See [docs/mcp.md](mcp.md). |
| **Any external bot (REST)** | HTTPS + shared bearer token (`BOT_API_TOKEN`) | All `/api/bots/*` endpoints below; polls `GET /api/bots/recipes/:id` for import completion. |
| **Savi (built-in Telegram bot)** | Currently imports Savora's TypeScript services directly and shares the database. It does **not** call the HTTP API yet. | `/api/bots/*` are the prepared path for API-only mode; RabbitMQ events are available too. |
| **Website (signed-in users)** | Next.js Server Actions and pages, not this REST API. | The same domain services the bot endpoints wrap; no `/api/bots/*` calls. |
| **Worker process** | Direct database access through the same services. | Recovers imports, publishes bot import events, purges expired trash. |
| **Deployment / health probes** | Plain HTTP. | `GET /api/health`. |

## Health

| Method | Path | Who uses it | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Docker Compose healthcheck, deployment probes | Public liveness/readiness probe: queries the database and returns `{ "status": "ok" }` or `503 { "status": "error" }`. |

## Recipes

| Method | Path | Who uses it | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/bots/import` | External bots | Import a recipe from a URL or from pasted text. Body `{ userId, url }` → `202 { recipeId, status: "queued" }`; the recipe id is pre-allocated and is the id the recipe will have when the draft is saved. Or body `{ userId, text, sourceUrl?, image? }` → `201 { recipeId, status: "completed", recipe, links }`; text is saved synchronously as a `NEEDS_REVIEW` draft with no import job and no events. `image` is an optional base64 image data URL for text imports. Send exactly one of `url` or `text`. URL imports fetch the page's own photo when available. |
| `GET` | `/api/bots/recipes` | External bots | Search/list the owner's library. Query: `userId` (required), `q` (title, ingredient, or folder name), `folder` (folder id, `all`, `none`), `favorites=1`, `outcome=all\|successful\|unsuccessful\|notTried`, `sort=newest\|title\|recentlyCooked\|favorites`, `page`, `pageSize` (1–100). Selecting a folder includes its accessible subfolders. |
| `GET` | `/api/bots/recipes/:id` | External bots | Full recipe (ingredients, steps, sources, attempts), `folder`, and `links: { origin, recipe }`. Returns `202 { recipeId, status }` while the import is queued/running, `404` when absent, failed, or another owner's recipe. |
| `PATCH` | `/api/bots/recipes/:id` | External bots | Partial edit. Only supplied fields change; `ingredients`/`steps` replace the whole array when supplied. Supports `title`, `description`, `status`, `language`, `prepTimeMinutes`, `cookTimeMinutes`, `totalTimeMinutes`, `servings`, `difficulty`, `notes`, `sourceUrl`, `image` (base64 data URL; `null`/empty removes it, omit to keep it), `folderId` (`null` unfiles), `folderName` (create/reuse folder; wins over `folderId`), `favorite`, `ingredients`, `steps`. Returns the updated `{ recipe, links }`. |
| `DELETE` | `/api/bots/recipes/:id` | External bots | Move the recipe to the trash (reversible; never a hard delete). `200 { recipeId, status: "trashed" }`. Idempotent. |
| `POST` | `/api/bots/recipes/:id/approve` | External bots | Confirm a `DRAFT`/`NEEDS_REVIEW` recipe as `READY`. `200 { recipeId, status: "ready" }`. Idempotent. |
| `POST` | `/api/bots/recipes/:id/restore` | External bots | Restore from the trash. `200 { recipeId, status: "restored" }`. Idempotent. |
| `POST` | `/api/bots/recipes/:id/cook` | External bots | Record that the user cooked the recipe. Body (all optional except `userId`): `outcome` (default `SUCCESSFUL`), `rating` 1–5, `cookedAt` (`YYYY-MM-DD` or ISO), `notes`, `changesMade`. Returns `{ recipeId, cookedAt, outcome, rating }`. |
| `POST` | `/api/bots/shopping-list` | External bots (legacy) | Add one recipe's ingredients to the owner's **most recently changed** list, creating it on demand. Body `{ recipeId, userId }` → `{ recipeId, list, createdList, added, skipped }`. Kept for compatibility; use the named-list endpoints below for full control. |

### Recipe list response shape

`GET /api/bots/recipes` returns:

```json
{
  "items": [
    {
      "id": "cmx…",
      "title": "עוגת תפוזים",
      "ownerId": "cmx…",
      "ownerName": "Demo User",
      "isFavorite": false,
      "folder": { "id": "cmx…", "name": "עוגות" },
      "status": "READY",
      "ingredientCount": 8,
      "prepTimeMinutes": 10,
      "cookTimeMinutes": 30,
      "totalTimeMinutes": 40,
      "servings": "4",
      "servingsText": null,
      "createdAt": "…",
      "updatedAt": "…",
      "sourceUrl": "https://…",
      "sourcePlatform": "example.com",
      "imageUrl": "/api/recipes/cmx…/image?v=1767225600000"
    }
  ],
  "page": 1,
  "pageSize": 24,
  "total": 1,
  "pageCount": 1
}
```

`GET /api/bots/recipes/:id` and `PATCH /api/bots/recipes/:id` return `{ "recipe": { … }, "links":
{ "origin": "…", "recipe": "…" } }`, where `recipe` adds `language`, `notes`, `ingredients`,
`steps`, `sources`, `attempts`, cooking summary fields, `imageUrl` (or `null`), and `recipeUrl`.
The site image endpoint (`GET /api/recipes/:id/image`) requires the signed-in owner's session;
bot callers receive the relative `imageUrl` alongside the rest of the recipe data.

## Folders

| Method | Path | Who uses it | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/bots/folders` | External bots | List the owner's folders (own + shared), with `q` name filter. Each folder: `id`, `name`, `parentId`, `recipeCount`, `subtreeRecipeCount`, `subfolderCount`, `isShared`, `sharedBy`, `createdAt`, `updatedAt`. |
| `POST` | `/api/bots/folders` | External bots | Create a folder. Body `{ userId, name, parentId? }` → `201 { folder: { id, name, parentId } }`. Duplicate name → `409 FOLDER_NAME_TAKEN`; unknown/foreign parent → `404 FOLDER_NOT_FOUND`. |

**View recipes inside a folder:** call `GET /api/bots/recipes?userId=…&folder=<folderId>`. The
folder id comes from `GET /api/bots/folders`. Nested subfolders are included automatically, and a
folder shared with the owner is searchable the same way.

## Shopping lists

| Method | Path | Who uses it | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/bots/shopping-lists` | External bots | All named lists with counts: `{ lists: [{ id, name, totalCount, checkedCount, remainingCount, createdAt, updatedAt }] }`. |
| `POST` | `/api/bots/shopping-lists` | External bots | Create a named list. Body `{ userId, name }` → `201 { list }`. |
| `GET` | `/api/bots/shopping-lists/:id` | External bots | One list with grouped items (`groups[].items[]` includes `id`, `name`, `quantity`, `unit`, `originalQuantityText`, `notes`, `isOptional`, `isChecked`, `recipeId`, `recipeTitle`, `createdAt`). |
| `PATCH` | `/api/bots/shopping-lists/:id` | External bots | Rename. Body `{ userId, name }` → `{ list }`. |
| `DELETE` | `/api/bots/shopping-lists/:id` | External bots | Delete the list and its items (recipes are untouched). `{ listId, status: "deleted" }`. |
| `POST` | `/api/bots/shopping-lists/:id/recipes` | External bots | Merge one recipe's ingredients into this specific list. Body `{ userId, recipeId }` → `{ recipeId, list: { id, name }, added, skipped }`. Re-adding is deduped. |
| `POST` | `/api/bots/shopping-lists/:id/items` | External bots | Add a manual item. Body `{ userId, name, quantity?, unit?, recipeId? }` → `201 { itemId, listId }`. `recipeId` optionally attributes the item to one of the owner's recipes. |
| `PATCH` | `/api/bots/shopping-lists/:id/items/:itemId` | External bots | Mark one item bought / not bought. Body `{ userId, isChecked }` → `{ itemId, isChecked }`. |
| `DELETE` | `/api/bots/shopping-lists/:id/items/:itemId` | External bots | Remove one item from the list. `{ itemId, status: "removed" }`. |
| `POST` | `/api/bots/shopping-lists/:id/clear` | External bots | Empty the list. Body `{ userId, checkedOnly? }`. `checkedOnly: true` removes only bought items. Returns `{ listId, cleared }`; the list itself and its name stay. |

Every list/item operation is scoped to both the owner and the list in the URL: a foreign list id,
a foreign item id, or an item that belongs to a different list returns `404`
(`SHOPPING_LIST_NOT_FOUND` or `SHOPPING_ITEM_NOT_FOUND`).

## Chat linking

| Method | Path | Who uses it | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/bots/chats` | External bots | Resolve `?channel=&externalChatId=` to `{ chat, ownerId }`, or `404 CHAT_NOT_FOUND`. |
| `POST` | `/api/bots/chats` | External bots | Redeem a website-generated link code and bind `(channel, externalChatId)` to its owner. Body `{ code, channel?, externalChatId, displayName?, username? }` → `{ chat, ownerId }`. Link codes are single-use, expire after 10 minutes, and are created only by a signed-in website user. |
| `DELETE` | `/api/bots/chats` | External bots | Unlink a chat by `channel` + `externalChatId` (query or JSON body). `{ channel, externalChatId, status: "unlinked" }`, or `404 CHAT_NOT_FOUND`. |

> **Note for Muse:** Muse connects through the recipes-only MCP server at `/api/mcp`. It can use
> OAuth 2.1 and have each user sign in with their existing Savora account, or a user can create a
> personal token in **Settings → Muse (MCP)**; either way the credential identifies the owner, so
> no chat linking is needed. See [docs/mcp.md](mcp.md). The website settings page still creates
> link codes for `channel=telegram` only.

## Import events (RabbitMQ, not HTTP)

Only URL imports submitted through `POST /api/bots/import` publish events (text imports are saved synchronously and publish none):

| Routing key | Meaning |
| --- | --- |
| `import.completed` | Recipe saved; `recipeId` and `recipeUrl` usable. |
| `import.failed` | Import failed or was blocked; `errorCode` / `errorMessage` explain why. |

Events are published to a durable topic exchange (`RABBITMQ_EXCHANGE`, default `savora.events`),
at-least-once, through a durable outbox with retries. Each subscriber declares its own durable
queue and binds it (usually `import.#`). Website and Telegram imports never publish. Full payload
and delivery notes: [`docs/bot/api.md`](bot/api.md#import-events-over-rabbitmq).

The MCP server does not consume RabbitMQ events; its `import_recipe` tool polls the same recipe
state internally (see [docs/mcp.md](mcp.md)). For REST bots, polling
`GET /api/bots/recipes/:id` until it answers `200` or `404` is simpler than a remote broker and
needs no push channel.

## MCP endpoint (Meta Muse)

| Transport | Path | Who uses it | Purpose |
| --- | --- | --- | --- |
| Streamable HTTP | `/api/mcp` | Meta Muse / MCP clients | Recipes-only MCP server. Auth: OAuth 2.1 (Muse signs in with the user's existing Savora account) or `Authorization: Bearer <personal MCP token>` created in **Settings → Muse (MCP)**; either credential's owner scopes every tool. OAuth discovery and the authorization server live under `/api/mcp-auth/*` and `/.well-known/*` (see [docs/mcp.md](mcp.md)). `MCP_TOKEN`/`MCP_USER_ID` remain an optional single-user fallback. Tools: `search_recipes`, `get_recipe`, `import_recipe`, `update_recipe`, `approve_recipe`, `record_cook`, `trash_recipe`, `restore_recipe`. |

## Configuration

```bash
BOT_API_TOKEN="$(openssl rand -base64 32)"   # minimum 24 chars, real random value
APP_BASE_URL="https://recipes.example.com"   # used in recipe links
RABBITMQ_URL="amqp://user:pass@host:5672/"    # optional, enables import events
MCP_OAUTH_SIGNING_KEY="<RSA PEM; see docs/mcp.md>"  # OAuth 2.1 access-token signing key
MCP_OAUTH_REDIRECT_HOSTS="agent.meta.ai,muse.ai,platform.muse.ai"  # DCR redirect allowlist (Muse default)
MCP_TOKEN="$(openssl rand -base64 32)"        # optional single-user MCP fallback
MCP_USER_ID="<site user id>"                  # required with MCP_TOKEN
```

- Without a real `BOT_API_TOKEN` every `/api/bots/*` endpoint answers
  `503 BOT_API_NOT_CONFIGURED` — this includes a fresh local `.env` that still has the
  `.env.example` placeholder.
- MCP users normally sign in through OAuth 2.1 in Muse, or create personal tokens in **Settings →
  Muse (MCP)**; personal tokens are stored hashed, identify their owner, and can be revoked
  individually. `MCP_TOKEN` + `MCP_USER_ID` are an optional single-user fallback and are inactive
  unless both are real values. OAuth requires `MCP_OAUTH_SIGNING_KEY` and a public
  `APP_BASE_URL`; its `mcp_oauth_*` tables are part of the committed Postgres migrations. See
  [docs/mcp.md](mcp.md) for generation and Muse specifics.
- The token is a single shared server-to-server secret: there is no per-bot identity, scope, or
  revocation yet. Treat it as full access to every user's data on the instance.
- `userId` is trusted once the bearer token is accepted; the token is the authorization boundary.
