# Savora · ספר המתכונים

Savora is a Hebrew-first personal recipe library. Save a recipe, edit it, and record **every cooking
attempt** with the outcome, rating, notes, and what you changed — so "did this work?" is a
history, not a single forgotten checkbox.

Built as a **modular monolith**: the recipe domain knows nothing about websites, Telegram, or
Facebook, so import channels and source adapters can be layered on without rewrites.

> **Status: feature-complete personal recipe library.** The website works end to end: manual entry,
> editing, library search/filters, cooking outcomes, favorite/trash lifecycle, folders with
> subfolders and sharing, named shopping lists, admin, and issue reports. Recipes import from any
> URL (Schema.org JSON-LD, microdata, or visible page text), from the **caption or author comment of
> a public Facebook post/reel/video**, from a pasted comment, and from an **AI conversation**
> (pasted text or a ChatGPT share link — deterministic first, with an optional DeepSeek fallback).
> The **Telegram bot (Savi)** is live: it long-polls Telegram by default (no public URL needed;
> webhook mode optional), accepts recipe URLs in private or group chats, imports them through the
> same service, and replies with the full recipe and links
> ([bot docs](docs/bot/README.md)). There is no native WhatsApp adapter; Meta Muse reaches the
> library through the recipes-only MCP server (`/api/mcp`). Video transcription is intentionally
> **not** built yet — see [Roadmap](#roadmap).

---

## What works today

- Per-user login (scrypt password hash + signed, httpOnly session cookie); the seeded account is
  the first site admin.
- **Admin area (`/admin`)**: site admins can see every account with recipe/import/list/bot counts
  and last activity, open a per-user page, **disable/re-enable** accounts, **reset passwords**, and
  **delete** accounts (cascading their data). Disabled accounts cannot sign in, submit imports, use
  the Telegram bot, or be read through the bot API; open website sessions stop working on the next
  request, and the disable bumps the session version so they never come back on re-enable. The
  **recent-activity feed** logs key
  actions across the website, Telegram, and bot API — logins, recipe lifecycle, imports, shopping
  lists, Telegram links, and admin actions — with filters by user, action, and date range plus
  pagination; rows are swept after `ACTIVITY_RETENTION_DAYS` (default 90). The **AI usage**
  dashboard (`/admin/ai-usage`) shows DeepSeek call counts, input/output/cache-hit tokens,
  estimated cost, a 30-day daily breakdown, and recent calls; rates live in `.env` and are
  estimates, not an official invoice. The **Request Center** (`/admin/requests`) lists every
  "report an issue / contact us" submission from users, including the error code, error message,
  page URL, and user agent captured automatically; admins can filter by status, category, user,
  and date, move requests between open / in progress / resolved, keep an internal note, and
  reply to the reporter in a shared conversation thread (an admin reply moves an open request
  into handling).
- **Account removal (`/settings/profile`)**: a signed-in user can delete their own account. All
  owned recipes, folders, shopping lists, imports, bot links, MCP tokens, and shares are removed,
  the account is marked inactive (all sessions revoked), and the device-local offline copy is
  deleted. Support reports and activity history survive, detached from the inactive account.
- **Contact / report an issue (`/contact`)**: a signed-in user can report a bug, wrong content, or
  a suggestion. The global error page and failed import pages link straight here with the error
  context pre-filled, so the admin sees exactly what went wrong. Reports survive account deletion
  and appear in the request center with an unread count badge in the admin nav. "My requests"
  lists the user's own reports with their status; opening one shows the three-step progress rail
  and the full admin conversation, and the user can reply (a reply reopens a resolved request).
- **Folders & subfolders (`/folders`)**: recipes can be filed into named folders, and folders
  can be nested inside folders. The folder tree shows direct and subtree recipe counts, and
  selecting a parent folder in the library includes its subfolders. Deleting a folder warns how
  many recipes (in the folder and its subfolders) are affected and asks whether to move them to
  another folder or keep them without a folder; recipes are never deleted with the folder.
  Folders can be **shared by email** with other existing users — either the folder alone or the
  folder with all its subfolders. Shared users see those folders under "תיקיות ששותפו איתי", can
  view their recipes, and can add new or existing recipes to them; the owner sees those recipes
  too. Sharing is managed from the folder's "שיתוף" dialog (add recipients, choose whether
  subfolders are included, or remove a share). Shared-folder recipes are read-only for non-owners.
- **Library cards** put the dish photo first (a soft placeholder when there is none), with the
  favorite heart and recipe-selection checkbox over the photo, the title and cooking time below,
  and the folder/status badges only when they add information.
- **Library**: an empty library shows one New recipe button and a friendly cookbook illustration
  (no search or filters). Once recipes exist, a compact search box with one Filters button, the
  **הכל / מועדפים / תיקיות** tabs, and a quiet sort dropdown replace the old control panel. Search
  matches recipe titles *and* ingredient names; Filters holds cooking outcome, folder, and page
  size; sort by newest, recently cooked, title, or favorites-first.
- **Favorites**: a heart on every recipe card and on the recipe page favorites a recipe instantly
  (optimistic, no reload); the **מועדפים** tab is a one-click shortcut to just those.
- **Shopping lists**: tick several recipe cards and save their ingredients to a **new named list** or
  **merge them into an existing one** in one click. Merging is double-safe: rows already on the
  target list (same recipe, ingredient, unit, and amount) are reported as skipped, not duplicated.
  Every line names (and links back to) the recipe it came from; lists can be created, renamed, and
  deleted, and items checked off while shopping, added manually (optionally attributed to a
  recipe), removed one by one, with a "remove bought" shortcut and a confirmed "empty the list".
- **Draft approval**: imports land as `ממתין לבדיקה`; **saving an edit approves the recipe**
  (the editor defaults the status to ready), and there is a one-click **אישור המתכון** on the
  recipe page. Once you have cooked it, the same banner says so and offers the button.
- **Trash**: a 🗑 icon on cards and on the recipe page asks for confirmation, then moves the
  recipe to `/trash` where it can be restored for **7 days** before being deleted permanently
  (ingredients, steps, sources, and cooking history included).
- **Recipe page**: ingredients with quantities and units, ordered preparation steps, times,
  servings, difficulty, notes, original source links.
- **Manual entry + editor**: add, edit, and delete recipes; per-ingredient quantity wording,
  optional flag, and confidence; per-step duration/temperature. The editor is a **three-step
  wizard** (מצרכים → שלבי הכנה → פרטים נוספים) with a sticky bar, so it never becomes one endless
  page — saving works from any step, and an invalid hidden field jumps you back to its step. Each
  recipe can carry an optional **dish photo**: the browser downscales it, the server re-encodes it
  to JPEG (max 1600px) with `sharp`, and the bytes live in the database (no external file store).
  URL imports also pull the page's own photo (Schema.org `image` / `og:image`) when available.
- **Read aloud**: the recipe page has a voice panel that reads the **ingredients** or the
  **cooking steps** aloud with the browser's built-in speech synthesis (free, on-device; no
  server or API key). Pick the mode, voice, and speed; play/pause, previous/next, and stop; the
  current item is shown as it is spoken and the screen stays awake while reading. See
  [the design doc](docs/design/recipe-voice.md).
- **"I cooked this"**: outcome (successful / unsuccessful / mixed / not rated), 1–5 rating,
  date, notes, changes made. Full attempt history; the latest attempt drives the badge and filters.
- **Import from a URL (any site)**: paste a recipe link, watch the pipeline stages, and get a
  `NEEDS_REVIEW` draft with title, description, servings, times, ingredients, and steps extracted
  from Schema.org JSON-LD or microdata — and, when a site has neither, from the visible recipe text
  of the page — plus provenance (source URL, page title, author).
- **Import from Facebook**: paste a public post/reel/video link. Resolution is layered: the caption
  or post text first, then comments written by the post's own author (top-level or nested replies),
  then a recipe link the author published (in the caption/post or their comment). If all three come
  up empty the job fails with a clear "recipe not found" alert. No login involved; post/reel id and
  author (read from the page JSON) are kept for provenance.
- **Import from a comment**: when the recipe is in a comment or nested reply, paste the text — same
  parser, and the post URL is stored as a `COMMENT` source.
- **Import from an AI conversation**: paste a ChatGPT conversation (or a public `chatgpt.com/share`
  link) and Savora lists the distinct recipes it finds. Each recipe can be read, saved as a
  `NEEDS_REVIEW` draft or discarded; explicit alternatives become versions/variants, and partial
  follow-up changes become per-change proposals (the optional DeepSeek fallback turns them into
  structured patches). The AI-suggested recipe name is used as the title. To keep tokens low, the
  fallback sends only focused recipe + change excerpts (or a compacted transcript when it must find
  recipes itself), with configurable input/output caps. AI use is **opt-in per import**: the
  checkbox is unchecked by default, and an unchecked import makes no AI request at all (also
  recorded per import in the database). The raw conversation is cleared as soon as the user saves
  or discards a candidate. See [the design doc](docs/design/ai-conversation-import.md).
- **Telegram bot (Savi)**: open `/settings/telegram`, connect with a one-time code (deep link or
  `/link <code>`), then send the bot a recipe URL. It imports using the same `ImportJob` pipeline and
  sends back the whole recipe with the original source URL and a link to the recipe page on the site.
  Long recipes keep all ingredients and both links; only the cooking steps are shortened. The bot
  long-polls Telegram by default (no public URL); webhook mode is available for deployments that
  can expose a public HTTPS URL. A private
  chat or a group/supergroup is linked to one account; a group of several people can therefore share
  one Savora account, while another chat can link to a different account. Details:
  [docs/bot/README.md](docs/bot/README.md).
- **Bot HTTP API + RabbitMQ events**: bots can import a URL (`POST /api/bots/import` → pre-allocated
  recipe id immediately), search/list the library, fetch the full recipe with origin + site links,
  edit/trash/restore/approve/cook, list/create **folders**, and manage **named shopping lists**
  (items, check-off, clear). Every bot action requires an explicit `userId` scope. Bots subscribe to
  `import.completed` / `import.failed` events published to RabbitMQ; the site publishes only for
  **bot API** imports and retries through a durable outbox. Auth is a shared `BOT_API_TOKEN` bearer
  secret. Full endpoint inventory: [docs/API.md](docs/API.md); detailed reference:
  [docs/bot/api.md](docs/bot/api.md).
- **MCP server for Meta Muse**: a remote Streamable HTTP MCP endpoint at `/api/mcp` lets Meta Muse
  (including Muse inside WhatsApp) import from a link, search and read recipes, edit or approve
  them, record cooking, and trash/restore recipes. Users sign in through **OAuth 2.1** with their
  existing Savora account (Dynamic Client Registration / Client ID Metadata Documents, PKCE) and
  approve a consent page; connected apps are listed and revocable in **Settings → Muse (MCP)**.
  Per-user personal tokens remain for clients that only support bearer tokens, and an optional
  `MCP_TOKEN` + `MCP_USER_ID` env pair remains a single-user fallback. No native WhatsApp adapter or
  new container is required. Setup and the copy-paste Muse prompt: [docs/mcp.md](docs/mcp.md).
- **Offline reading (installed app only)**: when Savora is launched as the installed PWA
  (`display-mode: standalone`), the profile page shows a **"שמירת המתכונים במכשיר"** switch
  (browser tabs do not display it). When it is on, the browser registers a service worker, caches
  the standalone `/offline` reader, and stores the recipe library visible to the user
  (own + shared folders, with ingredients, steps, sources, and cooking history) in **IndexedDB**.
  Each stored recipe keeps its `updatedAt` date and a server-computed `version` (a hash of its
  whole payload), so sync only downloads and rewrites recipes whose version differs from the app.
  Removed, trashed, archived, or unshared recipes are reported by id and deleted from the device
  copy. In the first sync (or after a schema bump) the whole library is sent once.
  With no network, any app link falls back to that cached reader with search, folder filtering,
  favorites, and recipe pages. The `User.offlineEnabled` column stores only the preference; the
  snapshot and its refresh timestamp live on the device. Disabling the switch removes the
  device-local snapshot; the service worker stays registered so an installed app can still open
  the offline reader's empty state.
- **Installable Android app (PWA)**: `/manifest.webmanifest` plus standard and maskable icons let
  Chrome install Savora to the home screen and launch it fullscreen, without browser chrome. The
  service worker is registered on every page for installability and the offline reader shell; the
  recipe snapshot is still opt-in. An install button appears in **Settings → Profile**, and in the
  account menu while Chrome is offering installation.
- **iOS app (personal use, Expo Go)**: `mobile/` is a small Expo (React Native) project that shows
  the website in a WebView inside **Expo Go** on an iPhone — no backend changes and no Apple
  account. Run `npm run local -- --lan --no-tunnel` (or use a tunnel/deployed URL), then
  `cd mobile && npx expo start` and scan the QR with the iPhone Camera; enter the reachable Savora
  address once. Expo Go + Metro must be running whenever the app is opened, and offline saving
  stays web-standalone-only. Setup: [mobile/README.md](mobile/README.md); feasibility, API gaps for a
  native App Store client, and phases: [docs/IOS_APP_EXPO.md](docs/IOS_APP_EXPO.md).
- **Honest unknowns**: unknown quantities, servings, or times stay empty and are listed in a
  "missing information" banner instead of being guessed. That applies equally to imports.

## Screens

![Library cards: star and trash on the top edge, status under the title, saved date and import link at the bottom](docs/screenshots/library-cards.png)

| Route | Purpose |
| --- | --- |
| `/login` | Sign-in (disabled accounts are refused) with a "forgot password" link |
| `/forgot-password` | Request a single-use password-reset link by email (always answers generically) |
| `/reset-password` | Choose a new password from the emailed link; revokes all existing sessions |
| `/signup` | Registration (open by default; when `SIGNUP_ENABLED=false`, only a valid admin invitation link `/signup?invite=…` can register, otherwise submitting shows an error and offers an admin approval request by email) |
| `/` | Library: list, search, outcome filter, sort |
| `/recipes/new` | Create a recipe manually, import from a link, or import from an AI conversation |
| `/recipes/[id]` | Recipe detail, cooking summary, "I cooked this", history |
| `/recipes/[id]/edit` | Editor |
| `/shopping-list` | Shopping lists index: create, open, delete |
| `/shopping-list/[id]` | One list grouped by recipe: check off, add, rename, remove, clear |
| `/shopping-list/add` | Add selected library recipes to a list |
| `/import` | Legacy route; redirects to `/recipes/new` |
| `/import/[id]` | Read-only import job status for bot/admin links |
| `/import/conversation/[id]` | Review an AI conversation import: candidates, versions, and proposals |
| `/settings/telegram` | Connect/disconnect the Telegram bot; generate a one-time link code |
| `/settings/mcp` | Connect Muse through OAuth 2.1 (connected apps) and create/revoke personal MCP tokens |
| `/settings/profile` | Change avatar, username/display name, email, password, offline-saving switch, and delete the account |
| `/offline` | Standalone cached reader: library, folders, search, and read-only recipe pages |
| `/trash` | Removed recipes, restore, or delete forever (auto-purged after the retention window) |
| `/folders` | Folder tree: create/rename/delete folders and subfolders, file recipes |
| `/contact` | Contact / report an issue and the user's own request history |
| `/contact/[id]` | One request: progress, conversation with the admin, reply box |
| `/admin` | Admin overview: totals and the latest activity |
| `/admin/users` | All accounts with stats and last activity |
| `/admin/users/[id]` | Per-user stats and activity; disable/enable, reset password, delete |
| `/admin/activity` | Paginated activity feed with user, action, and date-range filters |
| `/admin/requests` | Request Center: all user issue reports with filters, statuses, and notes |
| `/admin/ai-usage` | DeepSeek token usage and estimated cost dashboard |
| `/api/health` | Health probe for the container |
| `/api/offline/snapshot` | Signed-in incremental recipe/folder sync for the device copy (POST with known recipe versions; only when offline saving is enabled) |
| `/api/mcp` | MCP server (Streamable HTTP) for Meta Muse / AI clients; recipes only; OAuth 2.1 or personal tokens |
| `/api/mcp-auth/*` | OAuth 2.1 authorization server for Muse: discovery, DCR/CIMD, consent, token, revoke |
| `/api/bots/import` | Bot API: start an import, return the pre-allocated recipe id (202) |
| `/api/bots/recipes` | Bot API: search/list the owner's recipes (title, ingredient, folder) |
| `/api/bots/recipes/[id]` | Bot API: view / edit (PATCH) / trash (DELETE) a recipe |
| `/api/bots/recipes/[id]/approve` | Bot API: confirm a draft as ready |
| `/api/bots/recipes/[id]/restore` | Bot API: restore a recipe from the trash |
| `/api/bots/recipes/[id]/cook` | Bot API: record a cooking attempt |
| `/api/bots/folders` | Bot API: list/search or create folders |
| `/api/bots/chats` | Bot API: resolve, link, or unlink a channel chat |
| `/api/bots/shopping-lists` | Bot API: list/create named shopping lists |
| `/api/bots/shopping-lists/[id]` | Bot API: view, rename, or delete one list |
| `/api/bots/shopping-lists/[id]/recipes` | Bot API: merge a recipe into a specific list |
| `/api/bots/shopping-lists/[id]/items` | Bot API: add a manual item |
| `/api/bots/shopping-lists/[id]/items/[itemId]` | Bot API: check/uncheck or remove an item |
| `/api/bots/shopping-lists/[id]/clear` | Bot API: clear a list (or its checked items) |
| `/api/bots/shopping-list` | Bot API: merge a recipe into the current list (legacy) |

All UI is Hebrew with RTL layout; every user-facing string lives in
[`src/lib/i18n/he.ts`](src/lib/i18n/he.ts).

---

## Stack

| Concern | Choice | Version |
| --- | --- | --- |
| Framework | Next.js (App Router, Turbopack) | 16.5.1 |
| UI | React | 19.3.1 |
| Language | TypeScript (strict) | 5.9 |
| Styling | Tailwind CSS v4 | 4.3.3 |
| Data access | Prisma + `@prisma/adapter-pg` (`pg`) | 7.10.1 |
| Database | PostgreSQL 17 (migrations committed) | — |
| Validation | Zod at every external boundary | 4.6 |
| Sessions | `jose` HS256 JWT in an httpOnly cookie | 6.3 |
| HTML parsing | cheerio (JSON-LD + readable text) | 1.2 |
| HTTP client | undici (SSRF-pinned DNS lookup) | 8.14 |
| Telegram bot | standalone process: long polling (`getUpdates`) by default, optional webhook; Bot API over built-in `fetch` | — |
| Tests | Vitest (unit/integration, real PostgreSQL temp DB) + Playwright (UI automation) | Vitest 5.1 / Playwright 1.66 |

Deliberate version notes:

- **Prisma is pinned to 7.10.1.** Prisma 8 is a full rewrite (contract files, `@prisma/orm-*`
  packages, a new query API, and no `@prisma/client` 8 release yet), not a drop-in upgrade; moving
  to it is a deliberate future migration. Prisma 7 is Rust-free and therefore needs a driver
  adapter — `@prisma/adapter-pg` (node-postgres) is used against PostgreSQL everywhere: Docker
  Compose runs Postgres 17 locally/self-hosted, and Supabase provides managed Postgres for the
  Netlify deployment.
- **Cache Components is disabled** (`next.config.ts`). Every page is an always-fresh, per-user
  view; classic dynamic rendering is simpler than wrapping every auth/DB read in Suspense.
  Rationale in [ADR 0001](docs/adr/0001-initial-architecture.md).
- **System fonts, no Google Fonts**: Hebrew renders correctly offline, and the build needs no
  network access.

---

## Quick start

Prerequisites: Node.js ≥ 24.12 (developed on 24.16) and npm.

```bash
cp .env.example .env
# 1. set POSTGRES_PASSWORD (URL-safe), AUTH_SECRET, SEED_USERNAME / SEED_EMAIL / SEED_PASSWORD
# 2. set DATABASE_URL if you use a local Postgres on a different port/user

npm install                  # also runs `prisma generate` + the dependency patch
docker compose up -d postgres
npm run db:deploy            # applies the committed Postgres migrations
npm run db:seed              # creates your account (idempotent; re-run to reset the password)
npm run dev                  # http://localhost:3000
```

Tests need the same local Postgres running: `npm test` creates/drops a disposable `savora_test`
database. For the free **Netlify + Supabase** deployment, follow
[docs/NETLIFY_SUPABASE.md](docs/NETLIFY_SUPABASE.md).

Sign in with the seeded username/password.

### Two commands for local testing

```bash
npm run local        # 1) run in testing mode (Cloudflare tunnel + phone-ready URL)
npm run local:stop   # 2) stop everything (stack + tunnel, data volume preserved)
```

Builds and starts the full **Docker Compose** stack (Postgres, app, import worker, Savi Telegram
bot, and RabbitMQ) using the persistent `postgres-data` volume, then starts the **Cloudflare Quick
Tunnel** (`cloudflared` Compose profile), reads the temporary
`https://<random>.trycloudflare.com` URL from its logs, and points `APP_BASE_URL` for app/worker/bot
at that URL. This is the default **testing mode**: it works from a phone on any network, and bot
links use the public URL. The stack then waits for the website and bot to become healthy and prints
every URL. Quick Tunnel URLs are random and temporary per `cloudflared` container — testing only,
never production. Because the data lives in the `postgres-data` volume, Telegram chat links,
recipes, and imports survive restarts. The website is published on `APP_PORT` from `.env` (3010 in
this project; otherwise 3000). Running the command twice is safe: it detects the running stack and
reuses the tunnel URL.

```bash
npm run local -- --no-tunnel          # compose only, no Cloudflare (localhost / .env URL)
npm run local -- --lan                # bind 0.0.0.0 for same-Wi-Fi phone access (tunnel still on)
npm run local -- --lan --no-tunnel    # LAN only: APP_BASE_URL becomes http://<LAN-IP>:APP_PORT
npm run local -- --native             # native Node processes (next dev + worker + bot), no tunnel
npm run local -- --testing            # explicit testing mode (the default)
npm run local -- --no-bot             # compose: skip the Telegram bot
npm run local -- --no-worker          # compose: skip the import worker
npm run local -- --no-build           # compose: use the existing image (faster)
npm run local -- --seed               # also re-seed (updates the seeded account password)
npm run local -- --port 3005          # another website port (also updates APP_BASE_URL for the run)
npm run local:stop                    # same as `npm run local -- --stop`
npm run local -- --stop               # stop the stack/processes (volume preserved; tunnel off)
npm run local -- --restart            # stop, then start again
```

`--lan` publishes the app port on `0.0.0.0` so a phone on the same Wi-Fi can reach
`http://<this machine's LAN IP>:APP_PORT` directly. With testing mode on, `APP_BASE_URL` (and bot
links) stay on the public tunnel URL; add `--no-tunnel` to make the LAN URL the base URL instead.

Native mode uses the Postgres database in `DATABASE_URL`, applies pending migrations there, and is
the hot-reload option for day-to-day code changes. Start a local Postgres first (`docker compose up
-d postgres`); native mode stops the Compose app stack (leaving Postgres running) so only one bot
polls Telegram. It does not manage `cloudflared`; use Compose testing mode for tunnel access.

In the DSH web chat there are two matching commands:

- `/run-local` ([skill](.dsh/skills/run-local/SKILL.md)) — runs testing mode and reports the phone
  tunnel URL plus health results
- `/stop-local` ([skill](.dsh/skills/stop-local/SKILL.md)) — stops the stack and tunnel, preserving
  the data volume

### Scripts

| Script | What it does |
| --- | --- |
| `npm run local` | Run in testing mode: Docker Compose stack (Postgres + app + worker + bot + RabbitMQ) + Cloudflare Quick Tunnel, health-checked (see above) |
| `npm run local:stop` | Stop the stack and tunnel (data volume preserved) |
| `npm run build:netlify` | Netlify build: Netlify env preflight, apply Postgres migrations, seed if empty, then `next build` |
| `npm run deploy:check:netlify` | Validate Netlify + Supabase environment variables |
| `npm run dev` | Dev server with hot reload |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | `next typegen` (route types) then `tsc --noEmit` |
| `npm run lint` | ESLint (Next core-web-vitals + TypeScript rules) |
| `npm test` | Vitest: unit + integration against a throwaway PostgreSQL DB (requires local Postgres or `TEST_DATABASE_URL`) |
| `npm run test:automation` | Playwright UI automation against an isolated disposable DB (Chrome; see `tests/automation/README.md`) |
| `npm run test:automation:headed` | Same UI automation with a visible browser |
| `npm run deploy:prepare` | Build the self-contained `deploy/` folder (app + bot + worker + Docker files + deployment docs, no tests) |
| `npm run deploy:check` | Preflight-check the production `.env` before deploying (placeholders, secrets, Postgres/bot/RabbitMQ config) |
| `npm run db:migrate` | Create/apply a dev migration |
| `npm run db:deploy` | Apply committed migrations (used in Docker) |
| `npm run db:seed` | Create/update the personal account |
| `npm run db:seed:if-empty` | First-run seed: only creates the admin when the database is empty |
| `npm run db:reset` | Drop and rebuild the dev database |
| `npm run db:studio` | Prisma Studio |
| `npm run worker` | Import worker: reclaims queued/interrupted jobs |
| `npm run bot` | Run the standalone Telegram bot process (`bot/src/index.ts`) |
| `npm run bot:dev` | Same, with watch/restart on changes |
| `npm run mobile` | Start Metro for the Expo Go personal iPhone shell (`mobile/`); scan the QR in Expo Go |

---

## Project layout

```text
prisma/
  schema.prisma            # domain model (see below)
  migrations/              # committed, applied by db:migrate / db:deploy
  seed.ts                  # creates the first admin account (idempotent)
prisma7.config.ts          # Prisma 7 config (schema path + DATABASE_URL)
src/
  app/
    layout.tsx             # <html lang="he" dir="rtl">, global styles
    manifest.ts            # web app manifest (installable Android app / PWA)
    login/page.tsx         # public sign-in
    signup/page.tsx        # public registration
    offline/page.tsx       # static offline reader shell, cached by the service worker
    (app)/                 # authenticated route group
      layout.tsx           # nav shell; requireUser() guard
      page.tsx             # library
      recipes/new/page.tsx
      recipes/[id]/page.tsx
      recipes/[id]/edit/page.tsx
      folders/page.tsx     # folders + subfolders, sharing
      shopping-list/       # named lists (index, one list, add selected recipes)
      import/              # URL import status + conversation import review
      settings/            # telegram, mcp, profile
      contact/             # issue reports + the user's request history
      admin/               # accounts, activity, requests, AI usage
      trash/page.tsx
    api/health/route.ts    # container health probe
    api/bots/              # bot HTTP API (import, recipes, folders, chats, shopping lists)
    api/mcp/route.ts       # remote MCP server for Meta Muse / AI clients
    api/mcp-auth/          # OAuth 2.1 authorization server for Muse
    api/offline/           # offline snapshot endpoint for the device copy
    api/well-known/        # OAuth discovery metadata (rewritten from /.well-known)
  components/              # server components + client forms
  lib/
    i18n/he.ts             # every user-facing string
    offline/               # IndexedDB snapshot store, sync client, offline query helpers
    pwa/                   # beforeinstallprompt state for the install buttons
    quantity.ts            # deterministic quantity parsing ("1/2" -> 0.5, "חופן" -> unknown)
    dates.ts               # Asia/Jerusalem-safe date helpers
    categories.ts          # folder helpers
  server/
    db.ts                  # single Prisma client (driver adapter)
    auth/                  # password, session tokens, authenticate(), profile, actions
    recipes/               # schema (Zod), service, actions
    categories/            # folders, subfolders, shares
    shopping-list/         # schema (Zod), service, actions
    import/                # URL/comment/conversation import pipeline
    ai/                    # provider-agnostic AI extractor (DeepSeek first)
    events/                # RabbitMQ publisher + durable bot import event outbox
    bot/                   # link codes, bot chats, website actions
    bot-api/               # shared bot API auth + route helpers
    admin/                 # admin user management
    activity/              # activity feed + retention
    contact/               # issue reports / request center
    mcp/                   # MCP tools + OAuth helpers
    offline/               # builds the snapshot of recipes visible to one user
    (Vitest tests are co-located next to the code they cover.)
public/
  sw.js                    # offline service worker (shell cache + navigation fallback)
  icons/                   # PWA icons (any-size + maskable variants)
mobile/
  App.tsx                  # Expo Go shell: WebView around the website, server-address setup, link routing
  components/              # setup screen, load-error screen
  lib/                     # server URL normalization, theme colors
  assets/                  # app icons (Savora artwork)
  README.md                # how to run in Expo Go; limitations
bot/
  src/                     # standalone Telegram bot process (polling by default, optional webhook); see docs/bot/README.md
    core/                  # channel-neutral router, commands, callbacks, sessions
    features/              # linking, import flow, durable result delivery
    render/                # recipe/failure message formatting
    channels/telegram/     # Bot API client, update parser, HTTP webhook server
    i18n/                  # he/en bot labels and error text
tests/
  automation/              # Playwright UI specs, support helpers, and the saved ChatGPT share fixture
patches/                   # patch-package patch adapting cheerio-select to the security overrides
scripts/
  worker.ts                # import recovery + cleanup loop
  dev-local.sh             # one-command local stack (Compose + tunnel)
  prepare-deploy.mjs       # builds the self-contained deploy/ folder
  preflight-deploy.mjs     # production env preflight checks
.dsh/skills/               # DSH chat skills for /run-local and /stop-local
netlify.toml               # Netlify build (migrations + seed + next build) and Next.js plugin
docker-compose.worker.yml  # worker + Savi only (for Netlify + Supabase deployments)
deploy/                    # generated by `npm run deploy:prepare` (git-ignored: app + bot + worker + Docker files)
```

### Boundaries that matter

- `src/server/recipes/service.ts` is the **only** place that talks to Prisma for recipes. It
  takes an `ownerId` on every call, so the website and the Telegram bot share one code path.
- **DTOs never leak Prisma types.** Decimal → string, Date → ISO, so Client Components receive
  plain serializable objects.
- **Authorization is checked inside every Server Action**, not just by hiding UI — Server
  Actions are reachable via direct POST.
- **Source adapters and AI providers are explicit modules** — the conversation importer has its
  own adapter and optional DeepSeek fallback (behind `src/server/ai/`), without touching the recipe
  domain; generic AI extraction for URL text is still not built.

## Data model

`User` → `Recipe` → { `Ingredient`, `InstructionStep`, `RecipeSource`, `CookingAttempt`, `ImportJob` }.
All recipe-scoped rows cascade from `Recipe`, so deleting a recipe deletes its personal data.
`User` also owns named `ShoppingList`s and their `ShoppingListItem`s.
Bot support adds `BotChat` (a linked channel chat → owner), `BotLinkCode` (one-time website code),
`BotImportRequest` (durable per-chat delivery of an import result), and `BotSession` (reserved state
for future interactive prompts). The `channel` column is free-form so another messaging channel does
not need a migration. See [docs/bot/README.md](docs/bot/README.md#data-model).
Admin support adds `User.isAdmin` (site admin), `User.disabledAt` (blocked account), and
`ActivityLog` — an append-only feed with a nullable actor (`userId` becomes null when the account
is deleted), a target snapshot, and JSON metadata. See
[docs/ROADMAP_SAVI_SEPARATION.md](docs/ROADMAP_SAVI_SEPARATION.md) for the multi-user separation
work this sits on.

Rules encoded in the schema and services:

- `quantity`, `servings`, `prep/cook/total time`, `temperature` are **nullable**. Unknown is a
  first-class state; nothing is invented to fill a gap.
- Ambiguous quantities keep their wording (`originalQuantityText` = "חופן", "2-3"); an
  unambiguous value is additionally parsed into a decimal ("3/4" → `0.75` + original text). Same
  idea for servings (`servings` + `servingsText`).
- Ingredients and steps keep an explicit `position`; order is data, not insertion luck.
- `Recipe.isFavorite` is a per-recipe flag (owner-scoped like everything else) with an index on
  `(ownerId, isFavorite)`; favorites are filterable and sortable, but never move a recipe out of
  its normal sort unless you ask for the favorites sort.
- `Recipe.imageData` + `Recipe.imageMimeType` hold the optional dish photo as PostgreSQL `bytea`
  (already resized to JPEG ≤ 1600px). It is served by `GET /api/recipes/:id/image` with the same
  owner/shared-folder access check as the recipe page and a versioned, cacheable URL. Reads that
  do not need the bytes (library lists, recipe pages, offline snapshots) select only the MIME
  type and omit `imageData`, so photos never bloat ordinary queries.
- Deletion is two-phase: `Recipe.deletedAt` marks a recipe as trashed (invisible to the library,
  read-only, restorable), and only a separate "delete forever" removes the row and its children.
  The retention window is `TRASH_RETENTION_DAYS` (default 7).
- `ShoppingList` is a named, owner-scoped list; `ShoppingListItem.listId` cascades from it, so
  deleting a list removes its items but never the source recipes. Items are snapshots owned by the
  user, not a live view: name, amount, notes, and recipe title are copied when the item is added.
  `recipeId` uses `ON DELETE SET NULL` for the link, while `recipeTitle` keeps the attribution
  after the recipe is gone; the UI shows the live title while the recipe exists (renames stay in
  sync). Exporting into a list dedupes per (recipe, name, unit, quantity) **within that list**, so
  merging never doubles a row; distinct amounts of the same ingredient stay separate, and the same
  recipe can appear on several lists. The first iteration's implicit list was migrated to one
  "legacy" list per owner.
- Cooking outcome lives on `CookingAttempt`, never as a boolean on `Recipe`. The "latest
  outcome" is derived on read.
- `RecipeSource` keeps the original URL, platform, source type, access status, and retrieval
  time — provenance survives edits.
- `Recipe.extractionJson` / `ImportJob.extractionJson` are reserved for raw pipeline output, so a
  future re-import can never silently overwrite the user's edits.
- `BotImportEvent` is the durable outbox row for a bot import (one per BOT job): created at
  submission, claimed with `PENDING -> SENDING`, published to RabbitMQ with publisher confirms when
  the job reaches a terminal status, and retried by the maintenance pass. Subscriber registration
  lives in RabbitMQ (each bot declares a durable queue and binds it to the exchange), so the site
  stores no subscriber list.
- Imports allocate the future recipe id as the `ImportJob.id` (`recipe.id = job.id`), which is what
  lets the bot API return a real recipe id before extraction finishes.
- Enums (`RecipeStatus`, `CookingOutcome`, `AccessStatus`, …) are real Prisma enums; PostgreSQL
  stores them as enum types and Prisma validates them at the client boundary. `platform` stays a
  free string so new adapters do not need a migration.

## Importing a recipe from a URL

Link imports are available from `/recipes/new` (alongside manual creation), from the Telegram bot,
and from `POST /api/bots/import`. The shared pipeline is deterministic and staged:

```text
validate URL ──▶ fetch page ──▶ extract ──▶ create NEEDS_REVIEW draft
(SSRF guards)    (DNS-pinned,    (JSON-LD → microdata →
                  capped)         visible page text)
```

Non-Facebook links are recipe pages themselves, so extraction walks three layers and stops at the
first that yields a recipe:

1. **Schema.org JSON-LD** (`JSONLD`) — the exact, site-declared recipe: `@graph`, arrays of
   `@type`, `schema.org` URL types, `mainEntity`, nested `HowToSection`, and one broken JSON-LD
   block tolerated. Also supports `HowToStep` / `HowToSection` structures.
2. **Schema.org microdata / simple RDFa** (`MICRODATA`) — the same properties marked with
   `itemscope` / `itemprop` (or `typeof` / `property`), including `datetime`/`content` attributes,
   ingredient lists, and HowToSection names. Covers the older WordPress recipe themes that never
   emit JSON-LD.
3. **Visible page text** (`PAGE_TEXT`) — for sites with no structured data at all. The article/main
   text (noise-stripped) is fed through the same deterministic parser used for captions, which
   recognises `מצרכים` / `אופן הכנה` and `Ingredients` / `Instructions` headings and checkbox
   bullets (`▢`, `☐`, …). If the first `<article>` is a comment/sidebar and yields nothing, the
   noise-stripped `<body>` is tried as a second scope. Drafts land in `NEEDS_REVIEW`.

What it does today:

- **Drafts, never silent approvals.** Every import lands as `NEEDS_REVIEW` with a draft banner;
  unknown fields stay empty and appear in the missing-information list.
- **Ingredient lines parsed deterministically** (`"2 כוסות קמח"`, `"1/2 cup sugar"`,
  `"200 g butter"`, `"חופן מלח"` → unit without a count). Fractions keep their original wording.
- **Provenance**: the source row stores the final URL, page title, author, and retrieval time;
  `Recipe.extractionJson` keeps the raw extracted object separately from your edits.
- **Honest failures** with stable codes: `BLOCKED_URL`, `UNSAFE_PORT`, `HTTP_ERROR`,
  `NOT_HTML`, `FETCH_TOO_LARGE`, `FETCH_TIMEOUT`, `TOO_MANY_REDIRECTS`, `NO_STRUCTURED_RECIPE`.
  The job page explains the failure and offers retry or manual entry.
- **Facebook links** take the dedicated caption → author comment → author link path described
  below.

Not supported yet (by design): pages that render recipes with JavaScript only, `robots.txt`
checks, AI extraction for free-form text without section headings, Instagram, and sites that block
the fetcher's honest user agent.

### Facebook posts, reels, and videos

A **public** Facebook link can be imported without any login. The adapter tries the places a recipe
can live, in order, and stops at the first one that yields a structured recipe:

1. **Caption** (`CAPTION`) — the text the page already serves to anonymous clients (embedded JSON
   first, preview metadata second), parsed by the deterministic caption parser.
2. **Comments by the post's own author** (`COMMENT`) — public post/video pages embed a few top
   comments (and any replies included with them) in their JSON. Only comments written by the account
   that published the post are considered — a specific comment or a nested reply. Owner names come
   from `"owner"` / `owner_as_page` JSON, the caption credit, and the URL handle, and are matched by
   display name or profile URL. A reel page embeds no comments, so when the caption yields nothing
   the pipeline fetches the canonical video page (`watch/?v=<id>`) once to read them.
3. **A recipe link published by the author** (`LINK_FROM_CAPTION` / `LINK_FROM_COMMENT`) — external
   links in the caption or in the author's visible comments are followed through the generic
   Schema.org webpage extractor. Links posted by other commenters are ignored.
4. **Not found** — the job fails with `RECIPE_NOT_FOUND`; the job page explains what was searched
   and keeps the manual-entry and paste-comment paths available.

```text
facebook.com/reel/<id>            -> VIDEO
facebook.com/<page>/videos/.../<id>  -> VIDEO
facebook.com/watch/?v=<id>        -> VIDEO
facebook.com/<page>/posts/<id>    -> POST
permalink.php?story_fbid=...      -> POST
```

What it handles well: Hebrew-first captions with `מצרכים` / `למילוי בשר` / `אופן הכנה` sections,
`|`-separated captions, bullet and numbered lists, `Name: amount` lines, and the Hebrew quantity idioms
`3 וחצי`, `כוס וחצי`, `רבע כף`. Multi-component recipes keep their section labels on the steps and their
grouping in the ingredient notes.

What it does **not** do, deliberately:

- **No login, no credentials, no session/cookie automation.** Private or friends-only posts return
  `CAPTION_UNAVAILABLE` and the UI asks you to paste the text or add the recipe manually. (Rationale,
  including the Graph API alternative for Pages you administer: [ADR 0003](docs/adr/0003-facebook-adapter.md).)
- **Only the comments Facebook server-renders are searched.** A public video page exposes a couple of
  top comments without login, not the whole thread; a recipe comment deeper in the thread is not
  reachable automatically. In that case the job reports `RECIPE_NOT_FOUND`, and the paste path below
  (or the Graph API with a Page you administer) is the fallback.
- **Free-form captions/comments** with no headings do not become structured recipes yet — a Facebook
  post with no recognizable recipe now fails with `RECIPE_NOT_FOUND` instead of creating a verbatim
  draft. That is the AI stage.
- **Same-author only**: comments and links from other users are ignored even when they contain a
  recipe.

### Recipe is in the comments? Paste it

Recipe text often sits in a comment (or nested reply) that Facebook does not render for anonymous
clients. The import page offers a **paste** path for those cases:

- copy the author's comment, paste it into "המתכון בתגובות? מדביקים אותו כאן";
- the same deterministic parser turns `מצרכים` / `אופן הכנה` into ingredients and steps (nested replies
  work identically — it is just text);
- optionally add the post URL, which is stored as a `COMMENT` source of that post;
- anything unparsable is kept verbatim in the draft notes, never invented.

### How a job survives a restart

`ImportJob` is the queue. Submitting schedules the pipeline with Next's `after()` (response is
immediate); the job stays in the database if that best-effort handler dies.

Recovery and cleanup now run inside the website's maintenance pass
(`src/server/maintenance/service.ts`):

- **Polling paths recover their own job.** The import progress pages, the inline status action,
  MCP `get_recipe`, and the bot API status endpoint reclaim a queued or stale run when a client
  is still watching it (the pipeline's atomic claim prevents duplicate work).
- **Scheduled pass.** Netlify's scheduled function (`netlify/functions/maintenance.mts`) calls
  `/api/cron/maintenance` every 5 minutes, authenticated with `MAINTENANCE_CRON_SECRET`. It
  recovers queued/stale URL and conversation imports, purges expired trash, conversation imports,
  and activity rows, and retries due RabbitMQ bot events when configured.
- **Pages sweep too.** `/trash` purges expired recipes, the admin layout purges old activity, and
  `/import` purges old conversation imports, so retention works even with no scheduler.

A standalone `npm run worker` still wraps the same pass for self-hosted deployments and for
hosts without a scheduler:

```bash
npm run worker     # polls every WORKER_POLL_INTERVAL_MS, reclaims jobs stale for WORKER_STALE_AFTER_MS
```

The Netlify path can run the Savi bot alone (`docker-compose.worker.yml` starts only the bot by
default; add `--profile worker` to include the worker backstop).

### Bot HTTP API

External bots use `/api/bots/*` without touching the database. Full reference:
[`docs/bot/api.md`](docs/bot/api.md); rationale: [ADR 0007](docs/adr/0007-bot-api-webhooks.md)
and [ADR 0008](docs/adr/0008-rabbitmq-bot-events.md).

- **Auth:** `Authorization: Bearer $BOT_API_TOKEN` (or `X-Bot-Token`); without a configured
  token (24+ chars) the API returns `503`. The token is trusted server-to-server configuration;
  every data endpoint requires an explicit `userId` (missing → `400`, unknown → `404`, disabled →
  `403`). The shared token still has no per-bot identity; see
  [ADR 0008](docs/adr/0008-rabbitmq-bot-events.md) for the JWT/per-bot key recommendation when the
  bot surface grows.
- **Async import:** `POST /api/bots/import` with `{ url, userId }` returns `202 { recipeId, status:
  "queued" }` immediately. The id is pre-allocated (`ImportJob.id`) and becomes the recipe id; the
  pipeline runs via `after()` and the website's maintenance pass recovers it (polling the status
  endpoint also wakes a pending job). Fetching the id while pending returns `202`; after a failed
  import it returns `404` with the import error.
- **Recipes:** `GET /api/bots/recipes` searches/lists (title, ingredient, folder, favorites, sort,
  pagination); `GET /api/bots/recipes/:id` returns the full recipe detail, sources, `folder`, and
  `links: { origin, recipe }`; `PATCH` edits; `DELETE` trashes; `/approve`, `/restore`, `/cook`
  cover the lifecycle. `folder` is the API name for the recipe's folder (`category` internally).
- **Folders:** `GET /api/bots/folders` lists own + shared folders with counts; `POST` creates one.
  Recipes inside a folder come from `GET /api/bots/recipes?folder=<id>` (subfolders included).
- **Shopping lists:** named-list endpoints (`/api/bots/shopping-lists…`) cover create, list, view
  items, rename, delete, add a recipe to a specific list, add/check/remove items, and clear. The
  legacy `POST /api/bots/shopping-list` with `{ recipeId, userId }` still merges into the most
  recently changed list, creating it on demand. Re-adding is deduped (`added`/`skipped`).
- **RabbitMQ events (only bot API imports):** the site asserts the durable topic exchange
  `RABBITMQ_EXCHANGE` (default `savora.events`) and publishes one persistent message per
  completed/failed BOT import with routing key `import.completed` or `import.failed`. The payload
  includes `recipeId`, `jobId`, links, and errors; `messageId` is the job id. Bots subscribe by
  declaring their own durable queue and binding it (e.g. `import.#`) — there is no site-side
  subscriber registry. Website and Telegram imports never publish events.
- **Delivery durability:** a `BotImportEvent` outbox row is created at submission, claimed with
  `PENDING -> SENDING`, and marked `PUBLISHED` only after RabbitMQ confirms the persistent publish.
  Failures retry with 30 s doubling backoff (5 attempts, then `FAILED`); the maintenance pass
  (scheduled endpoint or optional worker) retries due rows and recovers stale claims. Publishing is
  at-least-once, so bots should dedupe on `jobId` + `event`. Set `RABBITMQ_URL` to enable events;
  without it imports still work but no bot events are produced.

### SSRF protection

Two independent layers, because validating a hostname and then letting the HTTP client resolve it
again is a DNS-rebinding hole:

1. **Per hop URL validation** — http(s) only, no embedded credentials, ports limited to 80/443,
   IP-literal block list, internal hostnames (`localhost`, `*.local`, `*.internal`, `*.lan`,
   `host.docker.internal`, `metadata.google.internal`, …) rejected, re-checked on every redirect.
2. **DNS-pinned lookup** — the undici `Agent` resolves the host itself and refuses the connection
   when any resolved address is private, loopback, link-local, CGNAT, multicast, or metadata
   space. The socket connects to the vetted address, so nothing can be re-pointed afterwards.

Requests are also bounded: ≤ 3 redirects, 10 s deadline, 5 MB body, HTML only.

## Testing

```bash
npm test
```

GitHub Actions runs `typecheck`, `lint`, and `test` on every push to `main` and on pull requests
([workflow](.github/workflows/ci.yml)).

682 Vitest tests. Unit tests cover quantity parsing (including Hebrew fractions), Hebrew date handling,
password hashing, session tokens, the login throttle, all Zod boundary schemas, URL/SSRF guards,
ingredient-line parsing, JSON-LD extraction (including malformed markup), readable-text extraction,
Facebook URL classification / caption ranking / author extraction, the deterministic caption parser
(Hebrew and English fixtures), and the fetcher's redirect/size/timeout/content-type behavior via an
injected `fetch`. Integration tests run real
Prisma queries against a **fresh temporary PostgreSQL database** migrated with the committed
migrations, and cover:

- create/read/update/delete with provenance and ordering,
- `"1/2"` → `0.5` while keeping the original wording; `"חופן"` → unknown,
- search by title and by ingredient, outcome filters, sorting, archived recipes hidden,
- multiple attempts with different outcomes and latest-outcome derivation,
- **ownership isolation**: another user cannot read, update, or delete, and cannot attach a
  cooking attempt,
- cascade deletion of ingredients, steps, sources, and attempts,
- pasted-comment imports: 15-ingredient draft with a `COMMENT` source, no-URL variant, unparsable
  text kept in the notes, short-text and invalid-URL rejection, and English text,
- the full import pipeline: draft creation from Schema.org HTML, provenance, job evidence,
  idempotent reprocessing, `NO_STRUCTURED_RECIPE`, blocked redirects, HTTP errors, and
  re-validation of a URL that was stored without going through the API,
- ownership scoping for import jobs,
- favorites: starring/unstarring, the favorites filter (alone and combined with search and
  outcome filters), favorites-first sorting, and refusing to star another owner's recipe,
- trash: moving out of the library, restoring, permanent deletion with children, the expired-only
  sweep, read-only behavior while trashed (no edit/cook/star), and owner scoping for all three
  operations,
- draft approval: DRAFT/NEEDS_REVIEW -> READY, no-op for ready/archived/trashed recipes, and
  owner scoping,
- shopping lists: creating/renaming/deleting named lists, index counts and ordering, exporting
  into a new or existing list with recipe attribution and selection order, merge idempotency
  (identical rows skipped, different amounts kept, the same ingredient from another recipe kept),
  list isolation, foreign/trashed lists and recipes, manual items, check/clear/remove per list,
  ownership isolation for every read and write, and attribution surviving recipe deletion while
  following renames,
- generic webpages: JSON-LD (existing), Schema.org microdata and RDFa extraction (ingredients,
  times, author, HowToStep/HowToSection), visible-page-text fallback with checkbox bullets,
  body-scope fallback when the first article is a comment/sidebar, microdata precedence over text,
  and the existing `NO_STRUCTURED_RECIPE` failure;
- Facebook imports: a public reel caption → 15-ingredient draft with `VIDEO` + reel id provenance, a
  login wall → `CAPTION_UNAVAILABLE` with no draft, an unstructured caption with no other source →
  `RECIPE_NOT_FOUND`, and a caption link → `LINK_FROM_CAPTION` import. Facebook **posts** whose
  recipe is in the post text (`POST` source type, slug/pfbid URL ids) and a post author's recipe
  comment matched through the page name in the title. The layered lookup: the author's recipe in a
  nested reply (`COMMENT` source), other users' comments ignored, the reel → watch-page comment
  fetch, a recipe link in the author's comment (`LINK_FROM_COMMENT`) with other users' links
  ignored, caption precedence over comments, and an `og:description` anchor so a related post's
  recipe cannot be mistaken for the post caption. Adapter unit tests cover comment extraction
  (top-level + nested replies, dedupe), owner names/aliases and matching by name or profile URL,
  post URL shapes, page-name-from-title detection, and keeping comment bodies out of the caption
  candidates.
- AI conversation import: transcript parsing, Markdown/component sanitization, multiple recipes in
  one conversation, versions/variants, partial-change proposals, the saved real ChatGPT share
  payload, share-link filtering and failure cases, persistence/processing, idempotent save,
  discard, owner isolation/history, and the optional DeepSeek fallback with an injected provider;
- bot API: auth (configured/unconfigured, Bearer/X-Bot-Token, timing-safe mismatch), recipe lookup
  with origin/site links and trashed recipes hidden, pending/failed import states, current shopping
  list creation/merge/multi-list selection/ownership, and recipe-without-ingredients handling;
- RabbitMQ bot events: config validation and exchange defaults, BOT-only enqueueing (website and
  Telegram imports produce no event), outbox idempotency, `import.completed`/`import.failed`
  payloads with recipe id/links (including `schemaVersion`), non-BOT safety, backoff retry and
  terminal failure, worker retry, and the pipeline creating `recipe.id = job.id` and publishing only
  for bot API imports;

The UI was additionally verified end to end in headless Chrome — login → create a recipe with a
fraction → record a cooking attempt → edit → search → filter → delete, and for imports: submit a
real recipe URL → watch polling flip the job to completed → open the draft → confirm the draft
banner and source link → failure state for a page without structured data → a private URL
rejected in the form → delete the draft. The shopping lists were driven the same way: create a
list → select two recipes → export into the existing list (3 attributed ingredients) → re-export
reports 3 duplicates and the list stays at 3 rows → create a second list and export one recipe into
it → add a manual item → check it off → remove bought → rename the list → export into a newly named
list → an export with no ingredients does not leave an empty list → delete a list and confirm the
nav badge. Zero client-side errors. Real-world check: importing
`bbcgoodfood.com/recipes/pasta-salmon-peas` produced an 8-ingredient, 4-step draft with servings
and times; the worker independently imported an orphaned job into a 13-ingredient draft. Live
Facebook checks: two public videos/reels returned their captions, owner names, and (via the reel's
canonical watch page or the video page directly) 2 top comments — none by the owner, so the layered
lookup correctly found no author comment instead of importing someone else's recipe. Two public
Hebrew Page **posts** parsed from the post text into 11-ingredient/5-step and 17-ingredient/11-step
recipes; anchoring to `og:description` was verified against a real post page that also embeds a
longer related English “Fruit Salad” recipe. A real Hebrew recipe site with no JSON-LD and no
microdata (`chefgalibenshimon.co.il`) produced a 9-ingredient/7-step draft from the visible page
text after comment areas were stripped.

### UI automation

```bash
npm run test:automation
```

Playwright drives a real Chrome session against an isolated server with a fresh disposable
Postgres database (it never touches the development database). The conversation-import spec
pastes the locally saved ChatGPT share fixture, checks that the review UI shows **two** recipes
with the follow-up questions as proposals and the sauce variants as versions, saves both
candidates, and verifies both recipes appear in the library with no browser errors. See
[`tests/automation/README.md`](tests/automation/README.md).

## Deployment (Netlify + Supabase, or self-hosted Docker)

Two supported paths:

- **Netlify + Supabase (free-friendly):** website, MCP server, and OAuth on Netlify; PostgreSQL on
  Supabase; Savi Telegram bot on a small always-on Docker host (`docker-compose.worker.yml`). The
  website handles import recovery and retention sweeps itself (request-triggered plus the Netlify
  scheduled function), so the standalone worker is optional. Step-by-step:
  **[docs/NETLIFY_SUPABASE.md](docs/NETLIFY_SUPABASE.md)**.
- **Self-hosted Docker (Oracle Always Free ARM / home server / Orange Pi):** the full Compose stack
  with PostgreSQL, app, worker, Savi, and RabbitMQ. Step-by-step:
  **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

For self-hosted Docker, build the self-contained deployment folder from the source checkout, then
copy only that folder to the host:

```bash
npm run deploy:prepare
rsync -a deploy/ user@your-host:~/savora/
```

On the host, from that folder:

```bash
cp .env.example .env                  # set AUTH_SECRET, SEED_*, APP_BASE_URL, POSTGRES_*, Telegram/RabbitMQ
chmod 600 .env                        # secrets stay readable only by the owner
docker compose build
docker compose run --rm --no-deps app node scripts/preflight-deploy.mjs   # blocks on placeholders
docker compose up -d --build
```

First start **initializes the data automatically**: the app container applies pending migrations
and creates the first admin from `SEED_*` only when the database has no accounts. No manual seed
step is needed, and restarts/rebuilds never reset an existing password. To reset the seeded admin
password later, run `docker compose exec app npx prisma db seed` explicitly.

`deploy/` includes the Savora website, Savi bot, import worker, PostgreSQL/RabbitMQ Compose config,
Prisma migrations/seed, the container start/preflight scripts, the Docker files, and the
deployment-facing docs. Tests, ADRs/design docs, caches, local database dumps, and `.env` are not
included. It is generated and git-ignored; edit the repository and rerun `npm run deploy:prepare`.

Automated deployment and backups:

- [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) deploys to a persistent Docker host
  after CI passes on `main` (or manually). It backs up PostgreSQL, builds, runs the production
  preflight, restarts the stack, and waits for `/api/health`. It skips cleanly until the `DEPLOY_*`
  secrets are configured; setup is in
  [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#6-continuous-deployment-github-actions).
- Netlify builds/deploys the website/MCP from Git; the build command applies migrations, seeds if
  empty, and builds Next.js (see `netlify.toml`).
- [`scripts/backup-db.sh`](scripts/backup-db.sh) takes a consistent PostgreSQL backup (`pg_dump`)
  and keeps the newest snapshots in `backups/`.
- The Netlify + Supabase path uses a free `*.netlify.app` HTTPS URL and Supabase Postgres; Savi runs
  on an always-on Docker host (`docker-compose.worker.yml`) and the worker is an optional backstop.
  The optional `cloudflared` Compose profile is **development/testing only**.

- PostgreSQL lives in the `postgres-data` volume, so rebuilding the image never touches your data.
- Migrations run automatically on container start (`prisma migrate deploy`).
- Health: `docker compose ps` shows the container healthy via `/api/health`.
- If the site is reachable from outside the LAN, put it behind HTTPS (Caddy, Tailscale, or a
  reverse proxy). With `NODE_ENV=production` the session cookie is `Secure`, so plain HTTP over
  the internet will not keep you signed in — by design.
- The Compose stack also runs Savi, the Telegram bot (`savora-bot`). Its default polling mode needs
  no published port or public URL; port 8081 is the internal health check (publish it only if you
  later enable webhook mode). The first admin is created automatically on first start from
  `SEED_*`; after that, follow [docs/bot/telegram-setup.md](docs/bot/telegram-setup.md) to create
  the bot, configure `TELEGRAM_*`, and link your account.
- RabbitMQ (`savora-rabbitmq`) is part of the Compose stack for bot import events: broker
  port 5672 and management UI http://localhost:15672 (change `RABBITMQ_*` in `.env`). Bots connect
  with the same credentials and declare their own queues; the app publishes to the
  `RABBITMQ_EXCHANGE` topic exchange. Data survives restarts in the `rabbitmq-data` volume.

### Backup and restore

```bash
./scripts/backup-db.sh        # backups/savora-<UTC timestamp>.dump, keeps the newest 14
```

The script runs `pg_dump` inside the Compose Postgres service, so it is safe while the stack is
running. Copy the file off the host (for example with `rclone` to Cloudflare R2 or another free
object store) and test a restore periodically. Restore with `pg_restore` after stopping
app/worker/bot (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#5-backup-and-upgrade)). For
Netlify + Supabase, use Supabase backups plus off-site `pg_dump` copies
([docs/NETLIFY_SUPABASE.md](docs/NETLIFY_SUPABASE.md)).

## Security notes

- Secrets only in `.env` (git-ignored, `chmod 600`); `.env.example` contains placeholders that the
  app rejects as real secrets, so a copied-but-unedited file fails closed instead of signing
  sessions with a publicly known key. `DEEPSEEK_API_KEY` is a server-side secret: keep it in
  `.env` (Docker Compose passes `.env` to the app and worker), never in `NEXT_PUBLIC_*` or source
  control. It is only used for the optional conversation AI fallback; leave it empty to disable.
  The default model is `deepseek-flash`; pricing env vars (`DEEPSEEK_PRICE_*` and
  `DEEPSEEK_PEAK_MULTIPLIER`) control the estimated cost shown on the usage dashboard.
- AI conversation import clears the raw transcript as soon as the user saves or discards a
  candidate; only the extracted candidate/version/proposal evidence and recipe provenance remain.
- Passwords: scrypt (N=16384, r=8, p=1) with a per-user salt, stored as a self-describing hash
  and compared with `timingSafeEqual`.
- Sessions: HS256 JWT, httpOnly + `SameSite=Lax` + `Secure` in production, 30-day expiry,
  signed with `AUTH_SECRET` (the example placeholder and secrets under 32 characters fail closed).
  Tokens carry the account's `sessionVersion`; a password reset or disable bumps it, revoking every
  previously issued session even though the token itself is stateless.
- Sign-in is by email (format-checked only, no verification mail); sign-up also asks for a
  username. The profile page lets a signed-in user change avatar, username/display name, email
  and password. Self-service registration can be closed with `SIGNUP_ENABLED=false`.
- Signup invitations: from `/admin/invites` an admin creates a single-use link `/signup?invite=…`
  with an optional note and a 1/7/30/90-day expiry. Only the SHA-256 hash of the token is stored,
  so the link is shown once at creation. The link lets its holder register even when
  `SIGNUP_ENABLED=false`; registration and invitation consumption happen in one transaction, so
  a link can never create two accounts even under concurrent submits. Admins can revoke unused
  invites, and redeemed invitations cannot be revoked (the account already exists). When public
  signup is open, an invitation is optional and an invalid one is ignored.
- Forgot password: `/forgot-password` emails a single-use link through Resend (`RESEND_API_KEY` +
  `EMAIL_FROM`, sender on a verified domain). Only a SHA-256 hash of the token is stored, it
  expires after 60 minutes, requesting a new link invalidates older ones, and a successful reset
  consumes every outstanding link and bumps `sessionVersion` to sign out all sessions. The
  request form answers identically for known and unknown addresses (no account enumeration) and
  is throttled at 3 requests per 15 minutes per email. Leave the two env vars empty to disable
  sending; the form still answers generically and the server log records why no mail went out.
- Login throttle: 5 failures per 15 minutes per email plus a 120-failure process-wide budget per
  15 minutes. The attempt is reserved synchronously before scrypt, so a concurrent burst cannot
  pass the check while the first hash is still running, and rotating emails cannot force
  unlimited hashing. The email map is bounded; it remains per-process and in memory.
- All input is validated with Zod before it reaches a service; every Server Action re-checks
  the session and re-scopes queries by `ownerId`.
- Admin area: `/admin` pages are gated by `requireAdmin()` (404 for non-admins), and every admin
  Server Action re-checks that the actor is an active admin inside the service. Self-disable and
  self-delete are refused, and the last active admin can never be disabled or deleted. Disabled
  accounts are rejected at sign-in, treated as signed out by `getCurrentUser` (disabled check and
  session-version check) on every request, blocked at the shared `submitImport` seam, and their
  linked bot chats and bot API results are refused while disabled. Password resets bump
  `sessionVersion` and sign out other open sessions.
- Imports fetch external pages through the SSRF-pinned fetcher: private/CGNAT/loopback addresses
  are blocked (including legacy/tunnelling IPv4-in-IPv6 forms: IPv4-compatible, NAT64, 6to4,
  Teredo, and site-local), redirects are re-validated, and requests have size and time caps.
  Fetched text is treated as data, not instructions.
- Telegram bot: account linking is a single-use, 10-minute code bound to the signed-in owner and
  acts per chat (private or group); a linked group shares its owner's library with all members;
  webhook mode requires the Telegram secret-token header and is body-capped; polling mode needs no
  inbound port; the bot token is never logged; a chat whose owner is disabled is treated as
  unlinked. See [docs/bot/README.md](docs/bot/README.md#security-and-scope).
- RabbitMQ: change the Compose `RABBITMQ_DEFAULT_USER`/`RABBITMQ_DEFAULT_PASS` defaults, keep the
  broker/management ports on the LAN (or firewalled), and use `amqps://`/TLS for a remote broker.
  Bot events are authenticated by broker credentials/vhost; the site does not sign individual
  messages. The bot HTTP API uses one shared `BOT_API_TOKEN`, not per-bot credentials.
- **Automated security scanning:** GitHub Actions runs CodeQL code scanning
  ([`.github/workflows/codeql.yml`](.github/workflows/codeql.yml)), dependency review on pull
  requests ([`.github/workflows/dependency-review.yml`](.github/workflows/dependency-review.yml)),
  and Dependabot for npm, GitHub Actions, and Docker ([`.github/dependabot.yml`](.github/dependabot.yml)).
  A scheduled `npm audit` workflow runs weekly and on pushes to `main`, writes the full report to
  the job summary, uploads it as an artifact, and fails only on **critical** advisories
  ([`.github/workflows/npm-audit.yml`](.github/workflows/npm-audit.yml)).
  In Settings → Code security and analysis, enable **Dependency graph** (required for Dependabot
  alerts and dependency review), **Secret scanning + push protection**, Dependabot alerts/security
  updates, and private vulnerability reporting. Report vulnerabilities privately per
  [SECURITY.md](SECURITY.md). The repository and its history contain no committed secrets; the
  only `.env`-like file is the placeholder [`.env.example`](.env.example).

## Known limitations

- Accounts: the first site admin is created automatically on first start from `SEED_*` (or
  manually with `npm run db:seed`), and additional users can register at `/signup`. Registration
  is **open by default** — anyone who can reach the site can create an account. Set
  `SIGNUP_ENABLED=false` for a personal/private deployment (the server action rejects
  registrations without a valid invitation); the preflight warns while it is left open. When
  closed, an admin can send a single-use invite link generated at `/admin/invites`, which lets
  the recipient register without opening public signup. Visitors without an invite still get the
  form: a submit returns an error and opens an approval-request dialog that creates an admin
  Request Center ticket with the visitor's email. Approving still means sending an invite or
  handling the account manually; the request itself never creates an account.
  Admins can view, disable/enable, reset passwords, and delete accounts, but cannot grant or revoke
  admin from the UI. Disabling bumps `sessionVersion`, so re-enabling does not restore sessions
  issued before the disable.
- Telegram bot: text messages only in private chats, groups, and supergroups (photo captions and
  `text_link` entities are not read; groups need BotFather privacy mode disabled for ordinary
  messages); one bot process per token/database; a rare duplicate result message is possible if the
  bot crashes after Telegram accepts a send and before the request is marked `SENT`; long recipes
  keep ingredients and both links but shorten cooking steps. WhatsApp and interactive follow-ups
  (e.g. shopping-list prompts) are scaffolded but not implemented. See
  [docs/bot/README.md](docs/bot/README.md).
- Shopping lists have no archive or completed-trip history (delete a list when the trip is done) and
  no print/share output yet. The same ingredient from two recipes stays on two lines, each
  attributed, because quantities are not summed or converted across units.
- Expired trash is purged by the maintenance pass, when `/trash` is opened, and by the scheduled
  Netlify function; with none of these running, a trashed recipe lingers a little longer (never the
  other way around).
- Facebook: public posts only; a public page embeds only a few top comments, so an author's recipe
  in a deeper comment needs the paste fallback (or an authorized Graph API path), and Facebook can
  change its markup at any time (that degrades to `PARTIAL`/`CAPTION_UNAVAILABLE`).
- Import supports pages with Schema.org JSON-LD, Schema.org microdata/RDFa, or recognizable visible
  recipe text; JavaScript-rendered pages, free-form text without headings, and image/video-only
  sources need the AI stage (Phase 3b).
- No `robots.txt` enforcement, no retries/back-off for failed jobs, and no duplicate detection —
  importing the same URL twice creates two drafts until Phase 6.
- Library search/filter/sort happen in the service after loading the owner's recipes. Fine for
  hundreds of recipes; move to SQL/denormalized counters when it matters.
- The login throttle is per-process and in memory: it resets on restart, is not shared across
  replicas, and its process-wide budget means a flood of failed logins can temporarily deny new
  sign-ins until the 15-minute window expires. Put per-IP limits at the reverse proxy for
  internet-facing deployments.
- No photos, tags, or duplicate detection yet; organization is by folders, favorites, and search.
- Netlify/serverless deployments cannot run the Savi long-polling bot, so keep
  `docker-compose.worker.yml` on an always-on host for the bot. Import recovery and cleanup run on
  Netlify via polling paths and the scheduled maintenance function (`MAINTENANCE_CRON_SECRET`);
  the standalone worker container is an optional backstop. Login/OAuth rate limits are in-memory
  per instance, and free Supabase projects can pause when idle.
- The Docker image is ~1.6GB because it keeps dev dependencies (the Prisma CLI is needed for
  `migrate deploy` and `db seed`); `output: "standalone"` is the future size optimization.
- Dependency advisories are handled with npm `overrides` plus one `patch-package` patch:
  `css-select` 7, `css-what` 8.1, `domutils` 4.1, `htmlparser2` 12 and `parse5` 8.1 (with its
  adapters) replace the vulnerable Cheerio transitives, and `effect` 3.22.6 / `mysql2` 3.27.0
  replace the exact pins inside Prisma's CLI/config chain.
  [`patches/cheerio-select+2.1.0.patch`](patches/cheerio-select+2.1.0.patch) adapts `cheerio-select`
  to those newer APIs (`_compileUnsafe`, `domhandler`'s `isTag`). `npm audit` currently reports
  **0 vulnerabilities**, and `postinstall` applies the patch automatically (`npm install`/`npm ci`).
  Cheerio 1.2.0 itself still declares the older ranges, so re-check the overrides when Cheerio
  publishes a release that supports the patched majors. Imports sit behind the authenticated/bot-linked
  boundary and fetches are capped at 5 MB.
- Bot API limits: one shared token (no per-bot identity/JWT yet), events are published only for
  `BOT` imports, and there is no site UI for RabbitMQ subscribers or event history. All data
  endpoints are owner-scoped by `userId` (`GET /api/bots/recipes/:id` is no longer global).
  Imports are URL-only; there is still no hosted OpenAPI document for the REST API. A recipes-only
  MCP server for Meta Muse / AI clients lives at `/api/mcp` ([docs/mcp.md](docs/mcp.md)); OAuth 2.1
  sign-in (DCR/CIMD, PKCE) is available through the pinned `mcp-auth-server` library, alongside
  per-user personal tokens and the optional single-user env fallback. The OAuth grant is
  all-or-nothing recipes (no read-only/write scopes yet), and the library is young (0.2.1).
  RabbitMQ event publishing requires `RABBITMQ_URL`; without it imports succeed but no events are
  emitted.

## Roadmap

Following the brief, in order:

1. ~~**Phase 3a — deterministic import**~~: job table + worker, URL/SSRF guards, fetcher,
   Schema.org extraction, drafts, import UI. **Done.**
2. **Phase 3b — AI extraction**: **partially done** for AI conversations — a provider-agnostic
   `ConversationAIExtractor` with DeepSeek as the first implementation produces Zod-validated
   proposals for partial changes. Generic URL-text AI extraction and conflict/confidence review
   are still pending.
3. ~~**Phase 4 — Telegram channel**~~ — **done**: standalone bot calling the same import service;
   long polling by default with optional webhook; link-code binding per chat (private or group);
   durable per-chat result delivery; full-recipe replies. See [docs/bot/README.md](docs/bot/README.md),
   [ADR 0005](docs/adr/0005-telegram-bot.md), and
   [ADR 0006](docs/adr/0006-polling-and-shared-chats.md). A WhatsApp adapter and interactive flows
   (e.g. "save to shopping list?") remain future work.
4. ~~**Phase 5 — Facebook adapter (public caption)**~~ — **done** (comments + Graph API remain). using only officially supported access paths, with graceful
   partial/blocked handling and a paste-text fallback.
5. **Phase 6+** duplicate detection, retry/recovery, second source adapter, video understanding.
6. **Hosting and bot separation** — move Savora to Netlify + Supabase Postgres, keep Savi and the
   worker on a persistent host, then move Savi to the bot API + events later. Step-by-step plan
   (including what is already prepared but unused): [docs/ROADMAP_SAVI_SEPARATION.md](docs/ROADMAP_SAVI_SEPARATION.md).

## Decisions

Architecture and stack decisions, with trade-offs and revisit triggers, are recorded in
[`docs/adr/0001-initial-architecture.md`](docs/adr/0001-initial-architecture.md) and
[`docs/adr/0002-url-import-pipeline.md`](docs/adr/0002-url-import-pipeline.md) and
[`docs/adr/0003-facebook-adapter.md`](docs/adr/0003-facebook-adapter.md) and
[`docs/adr/0004-shopping-list.md`](docs/adr/0004-shopping-list.md) and
[`docs/adr/0005-telegram-bot.md`](docs/adr/0005-telegram-bot.md) and
[`docs/adr/0006-polling-and-shared-chats.md`](docs/adr/0006-polling-and-shared-chats.md),
[`docs/adr/0007-bot-api-webhooks.md`](docs/adr/0007-bot-api-webhooks.md), and
[`docs/adr/0008-rabbitmq-bot-events.md`](docs/adr/0008-rabbitmq-bot-events.md).
Telegram-specific documentation lives separately under [`docs/bot/`](docs/bot/README.md). The original
project brief lives in [`docs/PROJECT_BRIEF_SAVORA.md`](docs/PROJECT_BRIEF_SAVORA.md). The iOS/Expo
plan (feasibility, API gaps, phases) lives in [`docs/IOS_APP_EXPO.md`](docs/IOS_APP_EXPO.md).

---

## License

[MIT](LICENSE) © Savora contributors. You can use, modify, and redistribute the code under the
terms of that license.

The fixture under `tests/automation/fixtures/` is captured from a public ChatGPT share and is used
only to exercise the conversation importer; its identifiers were anonymized before publishing.
