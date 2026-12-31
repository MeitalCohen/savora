# Savora MCP server (Meta Muse / AI clients)

Savora exposes a **remote Model Context Protocol (MCP) server** over **Streamable HTTP**, so Meta
Muse (including Muse inside WhatsApp) and other MCP clients can import, search, read, and manage a
personal recipe library.

- **Endpoint:** `${APP_BASE_URL}/api/mcp`
- **Transport:** Streamable HTTP (stateless; supports modern 2026-07-28 clients and stateless
  2025-era clients)
- **OAuth 2.1 (recommended for Muse):** users sign in with their normal Savora username/password and
  approve a consent page. The server advertises OAuth discovery metadata, supports **Dynamic Client
  Registration** (RFC 7591) and **Client ID Metadata Documents** (CIMD), and issues RS256 access
  tokens.
- **Personal token:** users can instead create a revocable bearer token in **Settings → Muse
  (MCP)** and paste it into a client that cannot do OAuth.
- **Optional fallback:** the `MCP_TOKEN` + `MCP_USER_ID` environment pair for a single-user
  deployment or break-glass access.
- **Identity:** the signed-in user (OAuth) or the token's owner (personal/fallback). Every tool is
  scoped to that user; there is no `userId` argument.
- **Scope:** recipes only (v1).

The endpoint runs inside the existing Next.js app
([`src/app/api/mcp/route.ts`](../src/app/api/mcp/route.ts)); no separate container, public port, or
WhatsApp adapter is needed. The OAuth server is [`mcp-auth-server`](https://github.com/cope/mcp-auth-server)
(0.2.1, pinned) mounted under `/api/mcp-auth/*`; it runs beside Savora's login rather than replacing
it, so the existing `User` table, password hashes, session cookie, and `/login` page stay in use.

## 1. Connect Meta Muse (OAuth 2.1, recommended)

### Before you start

1. `APP_BASE_URL` must be the **public HTTPS origin** Muse calls (scheme + host, no path, no
   trailing slash; for example `https://recipes.example.com`). OAuth discovery and the MCP routes
   are mounted at the origin root.
2. Configure `MCP_OAUTH_SIGNING_KEY` with an RSA private key (PKCS8 PEM). Generate one with:

   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out mcp-oauth.pem
   ```

   Put the PEM in `.env` on one line with literal `\n` escapes (the server accepts either that or a
   quoted multi-line value):

   ```dotenv
   MCP_OAUTH_SIGNING_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   ```

   Without a real key the OAuth endpoints answer `503 temporarily_unavailable`, while personal MCP
   tokens and the env fallback keep working.
3. Leave `MCP_OAUTH_REDIRECT_HOSTS` at its default, which includes Meta Muse's Dynamic Client
   Registration callback host (`agent.meta.ai`). Muse's CIMD clients (`muse.ai`,
   `platform.muse.ai`) do not need an allowlist entry. If you use another DCR client, add its exact
   HTTPS redirect host (comma-separated).
4. Run with Node.js **≥ 24.12** (the Docker image already uses Node 24). The OAuth library requires
   it; `package.json` reflects that requirement.

### Ask Muse to build the connector

In Muse (or Muse in WhatsApp), paste a prompt like:

```text
Build a custom integration to Savora, my recipe library. Its remote MCP server is at
https://recipes.example.com/api/mcp (Streamable HTTP). Use OAuth 2.1: discover the authorization
server from the protected-resource metadata, register or identify the client through DCR or Client
ID Metadata Documents, and show me the Savora sign-in and consent flow. I want to be able to:
import a recipe from a link, search and show recipes, edit or approve a recipe, record that I
cooked a recipe, and move recipes to the trash or restore them. Connect, test every tool end to
end, show me the results, and save the integration as a reusable skill.
```

If Muse asks how to authenticate, choose **OAuth 2.1 / browser sign-in** (not an API key). Do not
paste a Savora password into the chat — Muse opens the Savora `/login` page and you type it there.

If Muse's connector form asks for an **OAuth Client ID** instead of registering automatically, paste
one of Muse's published CIMD documents; our server fetches and validates it:

- `https://muse.ai/oauth/client.json` — the Muse app,
  callback `https://muse.ai/api/hatch/oauth/callback`
- `https://platform.muse.ai/oauth/client-metadata.json` — the Muse connector portal's credential
  test, callback `https://platform.muse.ai/oauth/credential-test/callback`

Both are public clients (PKCE, **no client secret**) and both are allowed by CIMD without an
`MCP_OAUTH_REDIRECT_HOSTS` entry. Muse's automatic Dynamic Client Registration uses callback
`https://agent.meta.ai/api/hatch/oauth/callback`; the default allowlist value is
`agent.meta.ai,muse.ai,platform.muse.ai`.

### What happens when a user connects

1. Muse discovers the Savora authorization server from the protected-resource metadata
   (`/.well-known/oauth-protected-resource`) and the authorization-server metadata.
2. Muse registers (DCR) or identifies (CIMD) itself, then starts the authorization-code flow with
   PKCE `S256`.
3. Because the user is not signed in to Savora, Muse is redirected to Savora's normal `/login` page.
   The user signs in with their existing username and password; the login page returns to the
   pending OAuth request.
4. Savora shows a Hebrew consent page naming the client and the redirect target. The user approves
   or denies. Denying returns `access_denied` to the client.
5. On approval, Muse receives an authorization code and exchanges it for that user's MCP tokens:
   an access token (1 hour) and a rotating refresh token (30 days). Access tokens are RS256 JWTs;
   refresh tokens are opaque and stored hashed.

Each user connects with their own Savora account, so every tool call is scoped to that user. The
session cookie only proves identity during authorization; MCP requests use the OAuth access token
in `Authorization: Bearer <token>`.

### Revoking access

Open **Settings → Muse (MCP) → Connected apps**. Each approval is listed with the client name and
approval date. A user can revoke access there; an admin can do the same from the user's admin page.
Revocation deletes the consent and revokes the refresh tokens, and Savora re-checks consent on every
MCP request, so an existing access token stops working immediately. The activity log records both
`MCP_OAUTH_AUTHORIZED` and `MCP_OAUTH_REVOKED`.

### Muse-specific troubleshooting

- **Muse asks for a Client ID:** use one of the CIMD URLs above; no client secret.
- **Muse chose a different DCR callback:** the server logs `MCP register rejected` with the attempted
  redirect URI. Add its exact host to `MCP_OAUTH_REDIRECT_HOSTS` and restart the app. Dynamic Client
  Registration only allows loopback, the configured HTTPS hosts, and the configured custom schemes.
- **The browser shows `http` or a localhost URL in the consent page:** `APP_BASE_URL` is still the
  local/tunnel URL. Use the public HTTPS URL for a real Muse connection.
- **A token refresh fails:** Muse should start a new authorization flow (normally it shows a sign-in
  prompt). Each user can also revoke the stale connection in Settings and reconnect.
- **Muse does not detect OAuth at all:** confirm
  `${APP_BASE_URL}/.well-known/oauth-protected-resource` returns JSON and that
  `/api/mcp` without a token returns a `WWW-Authenticate` header whose `resource_metadata` points at
  `${APP_BASE_URL}/api/mcp-auth/.well-known/oauth-protected-resource`.

### OAuth endpoints (reference)

- **Issuer:** `${APP_BASE_URL}/api/mcp-auth`
- **Protected-resource metadata (RFC 9728):**
  `${APP_BASE_URL}/.well-known/oauth-protected-resource` and
  `${APP_BASE_URL}/.well-known/oauth-protected-resource/api/mcp`
- **Authorization-server metadata (RFC 8414):**
  `${APP_BASE_URL}/.well-known/oauth-authorization-server/api/mcp-auth`
  (the OpenID discovery variant `/.well-known/openid-configuration/api/mcp-auth` is also served)
- **Authorization, token, registration, revocation:** `/api/mcp-auth/authorize`, `/token`,
  `/register`, `/revoke`
- **Consent / login resume:** `/api/mcp-auth/oauth/consent`, `/api/mcp-auth/oauth/resume`
- **401 challenge metadata URL:** `${APP_BASE_URL}/api/mcp-auth/.well-known/oauth-protected-resource`
  (an alias of the root protected-resource document)

The `/.well-known/*` routes are rewritten to internal route handlers so the site auth proxy does
not redirect metadata discovery to the login page.

## 2. Connect without OAuth (personal token)

Use this when a client only supports a bearer token/API key, or as a fallback while OAuth is being
set up.

1. Sign in to Savora.
2. Open the account menu (avatar) → **Muse (MCP)**, or go to `/settings/mcp`.
3. Create a token with a label, for example "Muse in WhatsApp".
4. **Copy the token immediately.** It is shown once and is never stored in plaintext.
5. Use it as `Authorization: Bearer <token>` in the client. You can revoke it from the same page at
   any time.

The settings page lists active tokens with their label, display prefix, creation date, and last
use. A user can keep several tokens (one per device or Muse account) and revoke each independently.
Only a SHA-256 hash of each token is stored; the full token never appears in the database or later
on the page.

For a bearer-token connector, ask Muse:

```text
Build a custom integration to Savora, my recipe library. Its remote MCP server is at
https://recipes.example.com/api/mcp (Streamable HTTP, bearer token auth). Ask me for my Savora
MCP token through the secure credential flow and send it as an Authorization: Bearer header.
I want to be able to: import a recipe from a link, search and show recipes, edit or approve a
recipe, record that I cooked a recipe, and move recipes to the trash or restore them. Connect,
test every tool end to end, show me the results, and save the integration as a reusable skill.
```

If Muse asks, the answers are: **HTTP** transport, **bearer token / API key** auth. Enter the
user's personal token through Muse's secure credential prompt (not in the chat). Meta does not
review custom connectors, and this token grants read/write access to that user's recipes — set
Muse's approval policy to require approval for writes and destructive actions.

### Optional single-user fallback

For a one-user deployment, or as an admin/emergency token, you can still configure:

```dotenv
MCP_TOKEN="<openssl rand -base64 32>"   # minimum 24 characters
MCP_USER_ID="<the Savora user id>"      # Admin → Users → copy the id from /admin/users/<id>
```

- Both values are required; the fallback is inactive unless the token is a real value and the user
  id is present (the `.env.example` placeholders are rejected).
- Personal tokens and OAuth take precedence.
- Every request using the fallback acts as `MCP_USER_ID`.
- Normal multi-user use does **not** need these variables.

## 3. Tools

All tools are owner-scoped to the authenticated user; there is no `userId` argument.

| Tool | What it does | Notes |
| --- | --- | --- |
| `search_recipes` | Search the library by title, ingredient, or folder name, or list all recipes. | Args: `query?`, `folder?` (id, `all`, `none`), `favorites?`, `outcome?`, `sort?`, `page?`, `pageSize?`. Returns summaries plus `recipeUrl`. |
| `get_recipe` | Return the full recipe (ingredients, steps, sources, times, notes, links). | If the id belongs to a running import, returns `{ status: "queued" \| "running" }`; failed imports return `IMPORT_FAILED` with details. |
| `import_recipe` | Add a recipe from a public `http(s)` URL or from pasted recipe text. | Args: exactly one of `url` or `text`, plus `sourceUrl?` (for text), `image?` (optional base64 dish photo, text only) and `waitSeconds?` (0–60, default 20, URL only). URL imports return the pre-allocated `recipeId`, status, and `recipeUrl` and fetch the page's own photo when available; text imports save synchronously and return `{ status: "completed", recipe, links }`. |
| `update_recipe` | Partial edit; only supplied fields change. | `ingredients`/`steps`, when supplied, replace the whole array. Supports `title`, `description`, `status`, `language`, times, `servings`, `difficulty`, `notes`, `sourceUrl`, `image` (base64 data URL; `null`/empty removes it, omit to keep it), `folderId`, `folderName` (create/reuse; wins over `folderId`), `favorite`, `ingredients`, `steps`. |
| `approve_recipe` | Confirm a `DRAFT`/`NEEDS_REVIEW` recipe as `READY`. | Idempotent. |
| `record_cook` | Record a cooking attempt. | `outcome` (default `SUCCESSFUL`), `rating` 1–5, `cookedAt` (`YYYY-MM-DD` or ISO), `notes`, `changesMade`. |
| `trash_recipe` | Move a recipe to the trash. | Reversible; never a permanent delete. Idempotent. |
| `restore_recipe` | Restore a trashed recipe. | Idempotent. |

The tools add MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`,
`openWorldHint`) so clients can show sensible approvals; `import_recipe` is marked open-world and
`update_recipe`/`trash_recipe` are marked destructive.

Folders and shopping lists are not exposed over MCP yet; the REST bot API already covers them
(see [`docs/API.md`](API.md)).

## 4. Import behaviour

`import_recipe` accepts exactly one of `url` or `text`; sending both or neither returns an
`INVALID_REQUEST` tool error.

### URL imports

`import_recipe` uses the same `submitImport` seam as the website, Telegram bot, and REST bot API.
It creates an `ImportJob` with `inputChannel = BOT`; the recipe id is pre-allocated and equals the
job id. Imported recipes are saved as `NEEDS_REVIEW` drafts — use `update_recipe` and
`approve_recipe` to finish them.

- `waitSeconds = 0` returns immediately with `status: "queued"`.
- With the default wait (20 s, max 60 s), the server starts the pipeline in-process and polls for
  the recipe. If it finishes inside the window it returns `{ status: "completed", recipe, links }`;
  otherwise it returns the current `queued`/`running` status and Muse should call `get_recipe` with
  the same `recipeId` again.
- If the pipeline is still running after the response, it is kept alive with Next.js `after`; the
  standalone worker remains the crash-recovery path.
- A failed/blocked import returns `IMPORT_FAILED` with `errorCode` and `errorMessage`.
- MCP does not consume RabbitMQ events; polling `get_recipe` is enough and needs no broker.

### Text imports

When the user gives the recipe in words (ingredients and steps) instead of a link, call
`import_recipe` with `text` (20–20,000 characters) and optionally `sourceUrl`. The call uses the
same deterministic pasted-text parser as the website's paste box, creates a `NEEDS_REVIEW` draft
synchronously, and returns `{ status: "completed", recipe, links }` immediately — no `ImportJob`,
no `waitSeconds`, and no `get_recipe` polling. `sourceUrl` is validated and recorded as the
recipe's source. Text that is too short, too long, or has an invalid `sourceUrl` returns
`INVALID_REQUEST` with the parser's message. If the text has no recognizable sections, the full
text is kept in the recipe notes so nothing is lost; use `update_recipe` to finish the draft.

## 5. Verify

### Discovery

```bash
curl -sS "$APP_BASE_URL/.well-known/oauth-protected-resource" | jq
curl -sS "$APP_BASE_URL/.well-known/oauth-authorization-server/api/mcp-auth" | jq
```

The protected-resource document names `${APP_BASE_URL}/api/mcp` as the resource and
`${APP_BASE_URL}/api/mcp-auth` as its authorization server. A request to `/api/mcp` without a token
returns `401` with a `WWW-Authenticate` header containing that protected-resource metadata URL.

### Personal token

A raw Streamable HTTP request with a personal token is enough to confirm auth and tool registration:

```bash
curl -sS -X POST "$APP_BASE_URL/api/mcp" \
  -H "Authorization: Bearer $SAVORA_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The response contains `search_recipes`, `get_recipe`, `import_recipe`, `update_recipe`,
`approve_recipe`, `record_cook`, `trash_recipe`, and `restore_recipe` (as JSON or an SSE `data:`
line, depending on the client/protocol revision).

### Authentication failures

- OAuth configured and no valid token → `401` with a `WWW-Authenticate` challenge pointing at the
  Savora authorization server. Invalid/revoked OAuth tokens and revoked consent also return `401`
  with `error="invalid_token"`.
- OAuth **not** configured (no signing key) and no valid personal token → JSON `401 UNAUTHORIZED`.
- A valid personal token whose account is disabled → `403 ACCOUNT_DISABLED`.
- The optional env fallback pointing at a user that no longer exists → `503 MCP_USER_NOT_FOUND`.
- If OAuth is misconfigured (no signing key / invalid `APP_BASE_URL`) the OAuth endpoints return
  `503 temporarily_unavailable` with a clear description.
- The OAuth endpoints have in-memory rate limits (20/min for Dynamic Client Registration, 120/min
  for the other OAuth routes, per client IP). The MCP endpoint itself is not separately rate-limited;
  use the reverse proxy if the deployment is publicly exposed.

Unit and integration tests live in [`src/server/mcp/`](../src/server/mcp/),
[`src/app/api/mcp/route.test.ts`](../src/app/api/mcp/route.test.ts), and
[`src/app/api/mcp-auth/route.test.ts`](../src/app/api/mcp-auth/route.test.ts). They exercise
personal-token auth, owner isolation, revocation, tool listing, read/write flows, import polling,
OAuth metadata/discovery, the full authorization-code + PKCE flow through the existing session,
consent, token exchange, MCP tool access, refresh-token rotation/replay, and consent revocation.

## 6. Security and limits

- **OAuth:** PKCE `S256` is mandatory; public clients use `token_endpoint_auth_method=none` and
  client secrets are not issued. Dynamic Client Registration is limited to loopback, configured
  HTTPS hosts, and configured custom schemes. CIMD metadata is fetched over HTTPS with a public-host
  / SSRF guard. Access tokens are short-lived RS256 JWTs (1 hour) signed with
  `MCP_OAUTH_SIGNING_KEY`; refresh tokens are opaque, stored hashed, expire after 30 days, and rotate
  on use. Reusing a rotated refresh token revokes the token family. Access tokens are re-checked
  against the user's current consent on every MCP request, so revoking a connected app stops access
  immediately. The package supports one all-or-nothing `recipes` grant; there is no read-only vs
  write scope yet. The package is young (0.2.1) and pinned; review its release notes when upgrading.
- **Personal tokens:** high-entropy bearer secrets. Only their SHA-256 hash is stored; the plaintext
  is shown once at creation. Treat a token like a password — it grants read/write access to its
  owner's recipe library.
- Tokens are revocable individually from `/settings/mcp`; the settings page shows the last-used
  time (updated at most every few minutes). Admins can see active token metadata (label, prefix,
  created/last used) and active OAuth consents on the user's admin page, and revoke either without
  ever seeing the secret.
- Every lookup re-checks ownership through the same owner-scoped services the website and bot use.
  A disabled account is refused, and deleting a user removes their tokens. The OAuth tables are
  cleaned up by a periodic package sweep; they are keyed by the Savora user id.
- Multiple users are supported through OAuth and per-user tokens. The optional
  `MCP_TOKEN`/`MCP_USER_ID` env pair is a single-user fallback; placeholders and partial
  configuration are ignored.
- Imports are URL-only over MCP. Photo/voice/pasted-text imports remain website-only.
- Recipe content is returned to Muse/Meta so it can be shown in WhatsApp; review Meta's privacy
  terms before connecting private recipes.

## 7. Deployment notes

- **Environment:** set `APP_BASE_URL` (public HTTPS origin, no path), a real
  `MCP_OAUTH_SIGNING_KEY`, and leave
  `MCP_OAUTH_REDIRECT_HOSTS` at the Muse default unless you add other DCR clients. The
  `.env.example` placeholders are rejected; the preflight warns when OAuth is unconfigured.
  `MCP_TOKEN`/`MCP_USER_ID` are optional and only for the single-user fallback.
- **Node:** requires Node.js ≥ 24.12 (Docker uses Node 24). `.nvmrc` is 24; use a 24.12+ runtime.
- **Database:** PostgreSQL. Both the `McpToken` table and the OAuth server's `mcp_oauth_*` tables
  are in the committed Prisma migrations (`prisma migrate deploy` on container start, or in the
  Netlify build via `npm run build:netlify`). Set `DATABASE_URL` to the runtime connection; when
  using a pooler (Supabase), set `DIRECT_URL` to the direct/session connection for migrations.
  See [NETLIFY_SUPABASE.md](NETLIFY_SUPABASE.md) for that deployment.
- **Serverless (Netlify):** the MCP endpoint and OAuth routes run in the Netlify deployment. Keep
  the worker on an always-on host for reliable import completion if a function times out; Muse
  can poll `get_recipe` while the worker finishes the job.
- **Docker Compose:** the `app` service already loads `.env`. After a code update run
  `docker compose up -d --build`; after changing only env values run `docker compose up -d`.
- **Settings:** users sign in through Muse OAuth, see/revoke connected apps, and create revocable
  personal tokens in **Settings → Muse (MCP)**. No env values are required for normal per-user
  operation beyond the OAuth signing key.
- **Reverse proxy:** expose `/api/mcp`, `/api/mcp-auth/*`, and the root `/.well-known/*` paths like
  the rest of the site; no new port or hostname is needed. Make sure the proxy forwards the
  `WWW-Authenticate` response header and does not redirect `/.well-known/*` to `/login`.
- **Cloudflare Quick Tunnel:** the URL changes on each start, so update both `APP_BASE_URL` and the
  MCP URL saved in Muse. OAuth client registrations and tokens are tied to the issuer URL; when
  `APP_BASE_URL` changes, reconnect the connector. Use a named tunnel or a stable domain for normal
  use.
- **Self-contained deploy folder:** run `npm run deploy:prepare` before copying `deploy/` so the new
  migration, settings page, OAuth routes, and this guide are included.
- **Signing-key rotation:** replace `MCP_OAUTH_SIGNING_KEY` and restart. Previously issued access
  tokens fail validation; refresh tokens can still be exchanged for new tokens after the restart
  unless you also revoke the connected apps. Revoking in Settings is the cleanest rotation.
