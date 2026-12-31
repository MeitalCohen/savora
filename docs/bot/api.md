# Savora bot HTTP API

Savora exposes a JSON API for bots (Telegram, WhatsApp, or any other automation) so they do not
need database access. Meta Muse uses the recipes-only MCP server at `/api/mcp`
([docs/mcp.md](../mcp.md)); other bots use this HTTP API and receive import events from RabbitMQ.
This is the detailed reference; the one-page inventory of every endpoint (including `/api/health`)
and who uses it is in [`docs/API.md`](../API.md). Design rationale:
[ADR 0007](../adr/0007-bot-api-webhooks.md) (API) and
[ADR 0008](../adr/0008-rabbitmq-bot-events.md) (RabbitMQ events).

## Authentication and configuration

Set these in the site's environment (`.env`):

```bash
BOT_API_TOKEN="$(openssl rand -base64 32)"   # minimum 24 characters
APP_BASE_URL="https://recipes.example.com"   # used for recipe/import links in responses and events
RABBITMQ_URL="amqp://recipe:password@rabbitmq:5672/"  # enables bot import events
RABBITMQ_EXCHANGE="savora.events"    # durable topic exchange (default shown)
```

Every request must send:

```http
Authorization: Bearer <BOT_API_TOKEN>
```

`X-Bot-Token: <token>` is accepted as an alternative. If `BOT_API_TOKEN` is unset or too short,
all endpoints answer `503 BOT_API_NOT_CONFIGURED`; a missing/wrong token is `401 UNAUTHORIZED`.

The token is a server-to-server secret that grants access to the whole single-user library. `userId`
is **required on every data endpoint** (query string or JSON body) and is the site's user id — a
linked chat already has it as `BotChat.ownerId`; another bot needs its own linking step or
configuration to know which site user it acts for. A missing id is `400`, an unknown user `404
USER_NOT_FOUND`, and a disabled account `403 ACCOUNT_DISABLED`. `userId` is still trusted once the
token is accepted: the shared token is the real authorization boundary, so use per-user/per-bot
credentials if this ever becomes multi-user.

Errors are JSON: `{ "error": { "code": "…", "message": "…" } }`.

Authorisation note: the shared token is intentionally simple for a single-user app. It has no
per-bot identity or revocation. For several independent bots/users, issue per-bot credentials or
short-lived JWTs (see [Known gaps](#known-gaps--possible-follow-ups)).

## `POST /api/bots/import`

Imports a recipe from a URL or from pasted text. Send exactly one of `url` or `text`.

**URL import** — starts an import and returns **immediately** with the recipe id. The id is
pre-allocated and is the same id the recipe will have when saved (`recipeId = ImportJob.id`).

```bash
curl -X POST "$APP_BASE_URL/api/bots/import" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"url":"https://www.facebook.com/reel/…","userId":"<site user id>"}'
```

```json
{ "recipeId": "cmx…", "status": "queued" }
```

- HTTP `202 Accepted`.
- `url` must be a valid `http(s)` URL accepted by the import guard. `userId` is the site user id.
- Failures of validation/user lookup return `400`/`404`; the extraction runs in the background.
- Consume the RabbitMQ import event (below) or poll `GET /api/bots/recipes/:id` until it answers
  `200`/`404`. The worker still recovers the job if the process dies.
- The same request also accepts `user_id` instead of `userId`.

**Text import** — saves the recipe synchronously with the same deterministic parser as the website
paste box. Useful when the recipe arrives as words (ingredients and steps) rather than a link.

```bash
curl -X POST "$APP_BASE_URL/api/bots/import" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"text":"מצרכים:\n…\nאופן הכנה:\n…","sourceUrl":"https://www.facebook.com/reel/…","userId":"<site user id>"}'
```

```json
{ "recipeId": "cmx…", "status": "completed", "recipe": { "…": "…" }, "links": { "origin": null, "recipe": "https://…/recipes/cmx…" } }
```

- HTTP `201 Created`; no import job, no background extraction, and no RabbitMQ event.
- `text` must be 20–20,000 characters; `sourceUrl` is optional and validated like `url`.
- The recipe is saved as a `NEEDS_REVIEW` draft — use `PATCH /api/bots/recipes/:id` to tidy it and
  `POST /api/bots/recipes/:id/approve` to mark it ready.
- Too-short/too-long text, an invalid `sourceUrl`, or sending both/neither of `url` and `text`
  returns `400 INVALID_REQUEST`.

## `GET /api/bots/recipes/:id`

Returns the whole recipe, its sources, and the two links a bot needs.

```json
{
  "recipe": {
    "id": "cmx…",
    "title": "Homemade Granola",
    "description": "…",
    "language": "he",
    "status": "NEEDS_REVIEW",
    "folder": null,
    "difficulty": null,
    "prepTimeMinutes": 10,
    "cookTimeMinutes": 30,
    "totalTimeMinutes": 40,
    "servings": "4",
    "servingsText": null,
    "notes": null,
    "ingredients": [
      {
        "id": "cmx…",
        "position": 0,
        "name": "whole rolled oats",
        "quantity": "2",
        "unit": "cups",
        "originalQuantityText": null,
        "notes": null,
        "isOptional": false,
        "confidence": "HIGH"
      }
    ],
    "steps": [
      {
        "id": "cmx…",
        "position": 0,
        "text": "Preheat the oven…",
        "durationMinutes": null,
        "temperatureValue": null,
        "temperatureUnit": null,
        "notes": null
      }
    ],
    "sources": [
      {
        "id": "cmx…",
        "platform": "loveandlemons.com",
        "sourceUrl": "https://www.loveandlemons.com/granola/",
        "externalId": null,
        "sourceType": "RECIPE_WEBPAGE",
        "accessStatus": "SUCCESS",
        "sourceTitle": "Homemade Granola",
        "sourceAuthor": "Jeanine Donofrio",
        "retrievedAt": "2026-12-16T14:48:41.606Z"
      }
    ],
    "createdAt": "…",
    "updatedAt": "…",
    "recipeUrl": "https://recipes.example.com/recipes/cmx…"
  },
  "links": {
    "origin": "https://www.loveandlemons.com/granola/",
    "recipe": "https://recipes.example.com/recipes/cmx…"
  }
}
```

- `userId=<site user id>` (or `user_id`) is required, in the query or JSON body. A recipe belonging
  to another owner is reported as `404`, so the shared token cannot read across users by guessing an
  id (see the [separation roadmap](../ROADMAP_SAVI_SEPARATION.md)).
- Recipes, import states, and chat links belonging to a **disabled** owner are hidden (lookups
  return `404`); data endpoints for a disabled owner return `403 ACCOUNT_DISABLED`.
- `recipe.folder` replaces the internal `category` field in every bot response. It is
  `{ id, name }` or `null` when the recipe is unfiled.
- `links.origin` is the URL the import was submitted with when the recipe came from an import job
  (the URL the user sent), otherwise the recipe's first recorded source URL.
- `links.recipe` / `recipe.recipeUrl` use `APP_BASE_URL`.
- While the import is still `queued`/`running`: `202 { "recipeId": "…", "status": "running" }`.
- Unknown id: `404 RECIPE_NOT_FOUND`.
- Failed/blocked import: `404 RECIPE_NOT_FOUND` with extra `status`, `errorCode`, and
  `errorMessage` fields.

## Bot API chat linking

These endpoints let an external bot bind a channel chat to a Savora owner without database
access. The current Savi process does **not** call them yet; it still redeems codes through the
shared database while the simple deployment mode is active. They are the prepared building blocks
for the API-only mode described in the [separation roadmap](../ROADMAP_SAVI_SEPARATION.md).

The code is still created by the signed-in website user on `/settings/telegram`; the caller only
redeems it. A chat is keyed by `(channel, externalChatId)`, and the same chat is always bound to
one owner.

### `POST /api/bots/chats`

```bash
curl -X POST "$APP_BASE_URL/api/bots/chats" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"code":"abcd2345","channel":"telegram","externalChatId":"-100123456","displayName":"Family group"}'
```

```json
{
  "chat": {
    "id": "cmx…",
    "channel": "telegram",
    "externalChatId": "-100123456",
    "ownerId": "<site user id>",
    "displayName": "Family group",
    "username": null
  },
  "ownerId": "<site user id>"
}
```

- `channel` defaults to `telegram`; `externalChatId` (also `external_chat_id`) is required.
- Link codes are single-use and expire after 10 minutes. Failures return `400` with
  `LINK_CODE_INVALID`, `LINK_CODE_EXPIRED`, or `LINK_CODE_USED`.
- Only the website can create a code for a signed-in account. The caller cannot choose the owner.

### `GET /api/bots/chats`

```bash
curl "$APP_BASE_URL/api/bots/chats?channel=telegram&externalChatId=-100123456" \
  -H "Authorization: Bearer $BOT_API_TOKEN"
```

Returns the same `{ chat, ownerId }` shape. An unknown chat returns `404 CHAT_NOT_FOUND`.

## `POST /api/bots/shopping-list`

```bash
curl -X POST "$APP_BASE_URL/api/bots/shopping-list" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"recipeId":"cmx…","userId":"<site user id>"}'
```

```json
{
  "recipeId": "cmx…",
  "list": { "id": "cmx…", "name": "רשימת קניות — 16 בדצמבר 2026" },
  "createdList": true,
  "added": 9,
  "skipped": 0
}
```

- "Current" list = the user's most recently changed list (`updatedAt`); it is created on demand
  with the default date-based name.
- Ingredients merge with the same dedupe as the website: a second call for the same recipe reports
  `added: 0, skipped: N` and does not double rows.
- The recipe must belong to the user and not be in the trash; otherwise `404 RECIPE_NOT_FOUND`.
- Unknown user: `404 USER_NOT_FOUND`.
- A recipe with no ingredients does not leave a new empty list behind (`list: null,
  createdList: false`).
- Also accepts `recipe_id` / `user_id`.
- For a specific list, manual items, checking items, and clearing, use the named shopping-list
  endpoints below.

## `GET /api/bots/recipes`

Search/list the owner's library. All query parameters except `userId` are optional.

```bash
curl "$APP_BASE_URL/api/bots/recipes?userId=<site user id>&q=שוקולד&folder=<folder id>&page=1&pageSize=24" \
  -H "Authorization: Bearer $BOT_API_TOKEN"
```

| Parameter | Meaning |
| --- | --- |
| `userId` (`user_id`) | **Required.** Site user id. |
| `q` | Matches recipe title, ingredient name, or folder name. |
| `folder` (`folderId`) | Folder id, `all` (default), or `none` (unfiled). A folder includes its accessible subfolders. |
| `favorites` | `1` / `true` to show favorites only. |
| `outcome` | `all`, `successful`, `unsuccessful`, `notTried`. |
| `sort` | `newest` (default), `recentlyCooked`, `title`, `favorites`. |
| `page`, `pageSize` | 1-based page; page size 1–100 (default 24). |

```json
{
  "items": [
    {
      "id": "cmx…",
      "title": "עוגת שוקולד",
      "folder": { "id": "cmx…", "name": "עוגות" },
      "status": "READY",
      "isFavorite": false,
      "ingredientCount": 8,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "page": 1,
  "pageSize": 24,
  "total": 1,
  "pageCount": 1
}
```

Items carry the full recipe summary (`ownerId`, `ownerName`, `description`, `difficulty`, times,
`servings`, `servingsText`, `deletedAt`, `sourceUrl`, `sourcePlatform`, and cooking summary fields).

## `PATCH /api/bots/recipes/:id`

Partial edit. Send only the fields to change; `ingredients` and `steps`, when supplied, replace
the whole array. The merged recipe is validated with the same rules as the website editor.

```bash
curl -X PATCH "$APP_BASE_URL/api/bots/recipes/cmx…" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"userId":"<site user id>","title":"עוגת תפוזים","prepTimeMinutes":15,"folderName":"קינוחים","favorite":true}'
```

| Field | Notes |
| --- | --- |
| `title`, `description`, `status`, `language`, `notes`, `sourceUrl` | Same limits as the recipe form. `status` is `DRAFT`, `NEEDS_REVIEW`, `READY`, or `ARCHIVED`. |
| `prepTimeMinutes`, `cookTimeMinutes`, `totalTimeMinutes`, `servings`, `difficulty` | Numbers or strings; send `null`/`""` to clear. |
| `folderId` | Move to an existing folder; `null` (or `""`) unfiles. |
| `folderName` | Create/reuse a folder by name (max 60 chars). Wins over `folderId`. |
| `favorite` | `true` / `false` to star or unstar. |
| `image` | Optional dish photo as a base64 data URL (`data:image/jpeg;base64,…`; JPEG/PNG/WebP/GIF). The server resizes it to JPEG ≤ 1600px. Send `null` or `""` to remove the picture; omit the field to keep the current one. |
| `ingredients` | `[{ name, quantity?, unit?, notes?, isOptional?, confidence? }]`; replaces all ingredients. |
| `steps` | `[{ text, durationMinutes?, temperatureValue?, temperatureUnit?, notes? }]`; replaces all steps. |

Returns `200 { recipe, links }` (same shape as `GET /api/bots/recipes/:id`). Invalid merged values
return `400 INVALID_REQUEST` with `issues: [{ path, message }]`; a foreign/trashed/unknown id
returns `404 RECIPE_NOT_FOUND`. Only the owner can edit; a recipe in a folder shared with the
caller stays read-only, like on the website.

## Recipe lifecycle

| Method & path | Body / query | Result |
| --- | --- | --- |
| `DELETE /api/bots/recipes/:id` | `userId` (query or body) | Move to trash: `{ recipeId, status: "trashed" }`. Idempotent. |
| `POST /api/bots/recipes/:id/restore` | `userId` (query or body) | Restore from trash: `{ recipeId, status: "restored" }`. |
| `POST /api/bots/recipes/:id/approve` | `userId` (query or body) | Confirm draft as ready: `{ recipeId, status: "ready" }`. |
| `POST /api/bots/recipes/:id/cook` | `{ userId, outcome?, rating?, cookedAt?, notes?, changesMade? }` | Record a cooking attempt: `{ recipeId, cookedAt, outcome, rating }`. `outcome` defaults to `SUCCESSFUL`; `rating` is 1–5; `cookedAt` is `YYYY-MM-DD` or ISO (defaults to now). |

Deleting is always a soft delete (trash). Trashed recipes disappear from list/search and `GET`,
and can be restored until the site's retention window purges them. Every action is owner-scoped and
returns `404 RECIPE_NOT_FOUND` for another user's recipe.

## Folders

The product calls recipe groups **folders**; the API uses `folder` everywhere (the internal
database model is still `RecipeCategory`).

### `GET /api/bots/folders`

```bash
curl "$APP_BASE_URL/api/bots/folders?userId=<site user id>&q=עוג" \
  -H "Authorization: Bearer $BOT_API_TOKEN"
```

```json
{
  "folders": [
    {
      "id": "cmx…",
      "name": "עוגות",
      "parentId": null,
      "recipeCount": 3,
      "subtreeRecipeCount": 5,
      "subfolderCount": 1,
      "isShared": false,
      "sharedBy": null,
      "createdAt": "…",
      "updatedAt": "…"
    }
  ]
}
```

Own folders plus folders shared with the user; `q` filters by name (case-insensitive). Use the
folder id with `GET /api/bots/recipes?userId=…&folder=<id>` to list the recipes inside.

### `POST /api/bots/folders`

```bash
curl -X POST "$APP_BASE_URL/api/bots/folders" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"userId":"<site user id>","name":"קינוחים","parentId":null}'
```

- `201 { folder: { id, name, parentId } }`.
- Duplicate folder name for this owner → `409 FOLDER_NAME_TAKEN`.
- Unknown/foreign `parentId` → `404 FOLDER_NOT_FOUND`.
- `name` is required (max 60 chars).

## Named shopping lists

Unlike the legacy `POST /api/bots/shopping-list` (which targets the most recently changed list),
these endpoints address a specific list by id. All are owner-scoped.

### `GET /api/bots/shopping-lists` / `POST /api/bots/shopping-lists`

```bash
curl "$APP_BASE_URL/api/bots/shopping-lists?userId=<site user id>" \
  -H "Authorization: Bearer $BOT_API_TOKEN"

curl -X POST "$APP_BASE_URL/api/bots/shopping-lists" \
  -H "Authorization: Bearer $BOT_API_TOKEN" \
  -H "content-type: application/json" \
  -d '{"userId":"<site user id>","name":"קניות לשבוע"}'
```

- `GET` → `200 { lists: [{ id, name, totalCount, checkedCount, remainingCount, createdAt, updatedAt }] }`.
- `POST` → `201 { list }`; `name` is required (max 80 chars).

### `GET` / `PATCH` / `DELETE /api/bots/shopping-lists/:id`

- `GET …/:id?userId=` → `{ list }` with grouped items:
  `{ id, name, totalCount, checkedCount, remainingCount, createdAt, updatedAt, groups: [{ key,
  recipeId, recipeTitle, items: [{ id, name, quantity, unit, originalQuantityText, notes,
  isOptional, isChecked, recipeId, recipeTitle, createdAt }], totalCount, remainingCount }] }`.
- `PATCH …/:id` body `{ userId, name }` → renamed `{ list }`.
- `DELETE …/:id` (userId query or body) → `{ listId, status: "deleted" }`. Items cascade; recipes
  are untouched.

### Adding recipes and items

```bash
# Merge a recipe into this list (same dedupe rules as the website).
POST /api/bots/shopping-lists/:id/recipes
{ "userId": "<site user id>", "recipeId": "cmx…" }
→ 200 { "recipeId": "cmx…", "list": { "id": "cmx…", "name": "…" }, "added": 9, "skipped": 0 }

# Add a manual item (recipeId is optional attribution).
POST /api/bots/shopping-lists/:id/items
{ "userId": "<site user id>", "name": "חלב", "quantity": "1", "unit": "ליטר" }
→ 201 { "itemId": "cmx…", "listId": "cmx…" }
```

### Changing and clearing items

```bash
PATCH  /api/bots/shopping-lists/:id/items/:itemId   { "userId": "…", "isChecked": true }
→ 200 { "itemId": "…", "isChecked": true }

DELETE /api/bots/shopping-lists/:id/items/:itemId?userId=…
→ 200 { "itemId": "…", "status": "removed" }

POST   /api/bots/shopping-lists/:id/clear   { "userId": "…", "checkedOnly": true }
→ 200 { "listId": "…", "cleared": 3 }
```

- `checkedOnly: true` removes only bought items; omit/false empties the whole list.
- The list itself and its name stay after a clear.
- A foreign list id → `404 SHOPPING_LIST_NOT_FOUND`; a missing/foreign item or one in a different
  list → `404 SHOPPING_ITEM_NOT_FOUND`.

## `DELETE /api/bots/chats`

Unlink a channel chat without the website:

```bash
curl -X DELETE "$APP_BASE_URL/api/bots/chats?channel=telegram&externalChatId=-100123456" \
  -H "Authorization: Bearer $BOT_API_TOKEN"
```

```json
{ "channel": "telegram", "externalChatId": "-100123456", "status": "unlinked" }
```

- `channel` defaults to `telegram`; the same values may be sent as a JSON body.
- Returns `404 CHAT_NOT_FOUND` when the chat is not linked.

## Import events over RabbitMQ

Only imports started through `POST /api/bots/import` (`InputChannel.BOT`) publish events. Imports
started from the website or the Telegram bot never publish. Publishing requires `RABBITMQ_URL`;
without it the API still works but no events are emitted.

The site declares a **durable topic exchange** (`RABBITMQ_EXCHANGE`, default
`savora.events`) and publishes one persistent message per completed/failed bot import:

| Routing key | Meaning |
| --- | --- |
| `import.completed` | A recipe was saved; `recipeId` and `recipeUrl` are usable. |
| `import.failed` | The import failed or was blocked; `errorCode`/`errorMessage` explain why and `recipeUrl` is `null`. |

**Subscriber registration is RabbitMQ itself.** The site has no subscriber table or registration
endpoint: each bot declares its own durable queue and binds it to the exchange (usually with
`import.#`). Bots can do this when they start, before sending imports. If no queue is bound, RabbitMQ
has nowhere to route the message and discards it (with no subscriber the broker cannot persist it).
A durable queue with `persistent` messages keeps events while the bot is offline; delete or
configure `x-expires`/`message-ttl` if you want bounded retention.

### Subscribing example (`amqplib`)

```js
import amqp from "amqplib";

const connection = await amqp.connect(process.env.RABBITMQ_URL);
const channel = await connection.createChannel();
const exchange = process.env.RABBITMQ_EXCHANGE ?? "savora.events";

await channel.assertExchange(exchange, "topic", { durable: true });
const { queue } = await channel.assertQueue("bot.my-bot.recipe-events", { durable: true });
await channel.bindQueue(queue, exchange, "import.#");
await channel.prefetch(1);

channel.consume(queue, async (message) => {
  if (!message) return;
  const event = JSON.parse(message.content.toString("utf8"));
  // Handle idempotently: event.jobId + event.event identifies one logical event.
  console.log(event.event, event.recipeId);
  channel.ack(message);
}, { noAck: false });
```

- Use one queue name per bot; multiple workers of the same bot can share it (RabbitMQ load-balances).
  Use a unique queue per consuming instance if every instance needs a copy.
- Keep the queue durable, publish with `persistent: true` (the site does), and ack only after
  processing; use a dead-letter queue for poison messages if needed.
- The management UI in Docker Compose is at `http://localhost:15672` (credentials from
  `RABBITMQ_DEFAULT_*`).

### Event payload

```json
{
  "schemaVersion": 1,
  "event": "import.completed",
  "recipeId": "cmx…",
  "jobId": "cmx…",
  "status": "completed",
  "sourceUrl": "https://www.facebook.com/reel/…",
  "ownerId": "<site user id>",
  "recipeUrl": "https://recipes.example.com/recipes/cmx…",
  "jobUrl": "https://recipes.example.com/import/cmx…",
  "errorCode": null,
  "errorMessage": null,
  "finishedAt": "2026-12-16T10:00:00.000Z"
}
```

A failed/blocked import sends the same shape with:

- `event: "import.failed"`
- `status: "failed"` or `"blocked"`
- `recipeUrl: null`
- `errorCode` / `errorMessage` populated

`recipeId` is present in both cases (the pre-allocated id), whether or not a recipe exists.

Message properties:

```text
exchange:        RABBITMQ_EXCHANGE
routingKey:      import.completed | import.failed
deliveryMode:    2 (persistent)
contentType:     application/json
messageId:       <job id>
type:            import.completed | import.failed
appId:           savora
headers:
  x-savora-event:               import.completed | import.failed
  x-savora-schema-version:      1
```

### Delivery semantics and retries

- A `BotImportEvent` outbox row is created when a bot import is submitted.
- The pipeline publishes when the job reaches `COMPLETED`, `FAILED`, or `BLOCKED` (best effort;
  delivery problems never fail the import).
- The site marks the event `PUBLISHED` only after the broker confirms the persistent publish.
  Failed publishes retry with exponential backoff: 30 s base, doubling, capped at 1 hour, 5 attempts,
  then `FAILED`. `npm run worker` retries due rows and recovers `SENDING` rows left by a crash.
- Delivery is **at-least-once** (a crash after publish before the row is marked can republish).
  Consumers should make handling idempotent using `jobId` + `event`; `messageId` is the job id.
- Events are only published for bot API imports, never for website or Telegram imports.
- The site does not record whether a queue consumed an event; RabbitMQ and the bot are responsible
  for queue durability, acks, and dead-lettering.
- Broker messages use RabbitMQ credentials/vhost security. There is no per-message HMAC signature.

## Known gaps / possible follow-ups

- **Auth:** one shared `BOT_API_TOKEN`; no per-bot credentials, JWT, scopes, or user binding.
- **Subscriber provisioning:** each bot must declare/bind its own RabbitMQ queue; there is no
  app-side registry, provisioning API, UI, or event history. There is no dead-letter exchange
  configured by the site.
- **Legacy shopping endpoint:** `POST /api/bots/shopping-list` still targets the latest-updated
  list; use the named `/api/bots/shopping-lists/:id` endpoints for explicit list selection.
- **Import input:** `POST /api/bots/import` accepts a URL or pasted text. Photo, voice, and
  conversation imports are available on the website but not over the bot API.
- **Integration surface for AI agents:** a recipes-only MCP server now lives at `/api/mcp`
  ([docs/mcp.md](../mcp.md)); Meta Muse can connect to it as a Custom Connector using OAuth 2.1 or
  a personal token. There is still no hosted OpenAPI document for this REST API.
- **User identity for new bots:** a bot can bind a chat and resolve its owner with
  `/api/bots/chats` (prepared; not used by the current Savi). It still authenticates with the
  shared token until per-bot credentials exist.
- **Event filters:** only bot API imports publish; there is no per-subscriber filtering by user,
  event, or source (each bot can filter in its consumer).
