# Recipe Library · ספר המתכונים

A Hebrew-first personal recipe library. Save a recipe, edit it, and record **every cooking
attempt** with the outcome, rating, notes, and what you changed — so "did this work?" is a
history, not a single forgotten checkbox.

Built as a **modular monolith**: the recipe domain knows nothing about websites, Telegram, or
Facebook, so import channels and source adapters can be layered on without rewrites.

> **Status: Phases 0–3 + Facebook caption import.** The website MVP works end to end (manual
> entry, editing, library search/filters, cooking outcomes). Recipes import from any URL that
> publishes Schema.org data, and from the **caption of a public Facebook post/reel/video**. AI
> extraction, Telegram, comments, and video transcription are intentionally **not** built yet —
> see [Roadmap](#roadmap).

---

## What works today

- Single-user login (scrypt password hash + signed, httpOnly session cookie).
- **Library cards** show the star and trash on the top edge, the status under the title, and a
  footer with when the recipe was saved plus the import link it came from.
- **Library**: search by recipe title *and* ingredient, filter by cooking outcome
  (successful / unsuccessful / not tried yet), filter to favorites, sort by newest, recently
  cooked, title, or favorites-first.
- **Favorites**: a ★ on every recipe card and on the recipe page stars a recipe instantly
  (optimistic, no reload); `★ מועדפים` in the nav is a one-click shortcut to just those.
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
  page — saving works from any step, and an invalid hidden field jumps you back to its step.
- **"I cooked this"**: outcome (successful / unsuccessful / mixed / not rated), 1–5 rating,
  date, notes, changes made. Full attempt history; the latest attempt drives the badge and filters.
- **Import from a URL**: paste a recipe link, watch the pipeline stages, and get a `NEEDS_REVIEW`
  draft with title, description, servings, times, ingredients, and steps extracted from
  Schema.org data — plus provenance (source URL, page title, author).
- **Import from Facebook**: paste a public post/reel/video link and get a draft from its caption —
  no login involved, with the post/reel id and author (read from the page JSON) kept for provenance.
- **Import from a comment**: when the recipe is in a comment or nested reply, paste the text — same
  parser, and the post URL is stored as a `COMMENT` source.
- **Honest unknowns**: unknown quantities, servings, or times stay empty and are listed in a
  "missing information" banner instead of being guessed. That applies equally to imports.

## Screens

![Library cards: star and trash on the top edge, status under the title, saved date and import link at the bottom](docs/screenshots/library-cards.png)

| Route | Purpose |
| --- | --- |
| `/login` | Single-user sign-in |
| `/` | Library: list, search, outcome filter, sort |
| `/recipes/new` | Manual recipe entry |
| `/recipes/[id]` | Recipe detail, cooking summary, "I cooked this", history |
| `/recipes/[id]/edit` | Editor |
| `/import` | URL import form + recent imports |
| `/import/[id]` | Live job progress, result, and retry |
| `/trash` | Removed recipes, restore, or delete forever (auto-purged after the retention window) |
| `/api/health` | Health probe for the container |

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
| Data access | Prisma + `@prisma/adapter-better-sqlite3` | 7.10.1 |
| Database | SQLite (file, migrations committed) | — |
| Validation | Zod at every external boundary | 4.6 |
| Sessions | `jose` HS256 JWT in an httpOnly cookie | 6.3 |
| HTML parsing | cheerio (JSON-LD + readable text) | 1.2 |
| HTTP client | undici (SSRF-pinned DNS lookup) | 8.14 |
| Tests | Vitest (real SQLite temp DB) | 5.1 |

Deliberate version notes:

- **Prisma is pinned to 7.10.1.** The `latest` tag pointed at an 8.0 **release candidate**;
  stable 7.x is the safe choice. Prisma 7 is Rust-free and therefore needs a driver adapter —
  `better-sqlite3` was chosen because it has prebuilt binaries for macOS arm64 and Linux arm64
  (the Orange Pi), so no compiler is needed in the image.
- **Cache Components is disabled** (`next.config.ts`). Every page is a single-user,
  always-fresh view; classic dynamic rendering is simpler than wrapping every auth/DB read in
  Suspense. Rationale in [ADR 0001](docs/adr/0001-initial-architecture.md).
- **System fonts, no Google Fonts**: Hebrew renders correctly offline, and the build needs no
  network access.

---

## Quick start

Prerequisites: Node.js ≥ 20.19 (developed on 24.16) and npm.

```bash
cp .env.example .env
# 1. set AUTH_SECRET    -> openssl rand -base64 32
# 2. set SEED_USERNAME / SEED_PASSWORD / SEED_DISPLAY_NAME

npm install          # also runs `prisma generate`
npm run db:migrate   # creates prisma/dev.db and applies the migration
npm run db:seed      # creates your account (idempotent; re-run to reset the password)
npm run dev          # http://localhost:3000
```

Sign in with the seeded username/password.

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | `next typegen` (route types) then `tsc --noEmit` |
| `npm run lint` | ESLint (Next core-web-vitals + TypeScript rules) |
| `npm test` | Vitest: unit + integration against a throwaway SQLite DB |
| `npm run db:migrate` | Create/apply a dev migration |
| `npm run db:deploy` | Apply committed migrations (used in Docker) |
| `npm run db:seed` | Create/update the personal account |
| `npm run db:reset` | Drop and rebuild the dev database |
| `npm run db:studio` | Prisma Studio |
| `npm run worker` | Import worker: reclaims queued/interrupted jobs |

---

## Project layout

```text
prisma/
  schema.prisma            # domain model (see below)
  migrations/              # committed, applied by db:migrate / db:deploy
  seed.ts                  # creates the single personal account
prisma7.config.ts          # Prisma 7 config (schema path + DATABASE_URL)
src/
  app/
    layout.tsx             # <html lang="he" dir="rtl">, global styles
    login/page.tsx         # public
    (app)/                 # authenticated route group
      layout.tsx           # nav shell; requireUser() guard
      page.tsx             # library
      recipes/new/page.tsx
      recipes/[id]/page.tsx
      recipes/[id]/edit/page.tsx
    api/health/route.ts    # container health probe
  components/              # server components + two client forms
  lib/
    i18n/he.ts             # every user-facing string
    quantity.ts            # deterministic quantity parsing ("1/2" -> 0.5, "חופן" -> unknown)
    dates.ts               # Asia/Jerusalem-safe date helpers
  server/
    db.ts                  # single Prisma client (driver adapter)
    auth/                  # password, session tokens, authenticate(), actions
    recipes/               # schema (Zod), service, actions
```

### Boundaries that matter

- `src/server/recipes/service.ts` is the **only** place that talks to Prisma for recipes. It
  takes an `ownerId` on every call, so the website, and later Telegram, share one code path.
- **DTOs never leak Prisma types.** Decimal → string, Date → ISO, so Client Components receive
  plain serializable objects.
- **Authorization is checked inside every Server Action**, not just by hiding UI — Server
  Actions are reachable via direct POST.
- **Source adapters and AI providers are absent, not stubbed** — adding them will not require
  touching the recipe domain.

## Data model

`User` → `Recipe` → { `Ingredient`, `InstructionStep`, `RecipeSource`, `CookingAttempt`, `ImportJob` }.
All recipe-scoped rows cascade from `Recipe`, so deleting a recipe deletes its personal data.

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
- Deletion is two-phase: `Recipe.deletedAt` marks a recipe as trashed (invisible to the library,
  read-only, restorable), and only a separate "delete forever" removes the row and its children.
  The retention window is `TRASH_RETENTION_DAYS` (default 7).
- Cooking outcome lives on `CookingAttempt`, never as a boolean on `Recipe`. The "latest
  outcome" is derived on read.
- `RecipeSource` keeps the original URL, platform, source type, access status, and retrieval
  time — provenance survives edits.
- `Recipe.extractionJson` / `ImportJob.extractionJson` are reserved for raw pipeline output, so a
  future re-import can never silently overwrite the user's edits.
- Enums (`RecipeStatus`, `CookingOutcome`, `AccessStatus`, …) are real Prisma enums; SQLite
  stores them as text and Prisma validates them at the client boundary. `platform` stays a free
  string so new adapters do not need a migration.

## Importing a recipe from a URL

`/import` accepts an `http(s)` link. The pipeline is deterministic and staged:

```text
validate URL ──▶ fetch page ──▶ extract ──▶ create NEEDS_REVIEW draft
(SSRF guards)    (DNS-pinned,    (Schema.org
                  capped)         JSON-LD)
```

What it does today:

- **Schema.org `Recipe` only.** Handles `@graph`, arrays of `@type`, `schema.org` URL types,
  `mainEntity`, nested `HowToSection`, and tolerates one broken JSON-LD block.
- **Drafts, never silent approvals.** Every import lands as `NEEDS_REVIEW` with a draft banner;
  unknown fields stay empty and appear in the missing-information list.
- **Ingredient lines parsed deterministically** (`"2 כוסות קמח"`, `"1/2 cup sugar"`,
  `"200 g butter"`, `"חופן מלח"` → unit without a count). Fractions keep their original wording.
- **Provenance**: the source row stores the final URL, page title, author, and retrieval time;
  `Recipe.extractionJson` keeps the raw extracted object separately from your edits.
- **Honest failures** with stable codes: `BLOCKED_URL`, `UNSAFE_PORT`, `HTTP_ERROR`,
  `NOT_HTML`, `FETCH_TOO_LARGE`, `FETCH_TIMEOUT`, `TOO_MANY_REDIRECTS`, `NO_STRUCTURED_RECIPE`.
  The job page explains the failure and offers retry or manual entry.

Not supported yet (by design): pages that render recipes with JavaScript only, pages without
Schema.org data (needs the AI stage), `robots.txt` checks, Facebook/Instagram, and pasted text.

### Facebook posts, reels, and videos

A **public** Facebook link can be imported without any login. The adapter reads the caption the page
already serves to anonymous clients (embedded JSON first, preview metadata second), then the same
deterministic caption parser extracts the recipe:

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
- **Comments are not read automatically** (they are login-walled; see ADR 0003). A recipe that lives
  in a comment uses the paste path on `/import`, or the Graph API with a Page you administer.
- **Free-form captions** with no headings do not become structured recipes yet — you get the caption
  verbatim in the draft notes plus a `no_sections_detected` flag. That is the AI stage.
- One useful escape hatch exists: if the caption contains a link to the recipe page and has no sections,
  the pipeline follows that link and imports the page's Schema.org data (`LINK_FROM_CAPTION`).

### Recipe is in the comments? Paste it

Recipe text often sits in a comment (or a nested reply) rather than the caption. Facebook does **not**
serve comment bodies to anonymous clients — verified: `mbasic` redirects to login, the public comments
plugin returns a JS shell, and the post JSON only carries a `if_viewer_can_see_comments` permission
node. So the import page offers a **paste** path:

- copy the author's comment, paste it into "המתכון בתגובות? מדביקים אותו כאן";
- the same deterministic parser turns `מצרכים` / `אופן הכנה` into ingredients and steps (nested replies
  work identically — it is just text);
- optionally add the post URL, which is stored as a `COMMENT` source of that post;
- anything unparsable is kept verbatim in the draft notes, never invented.

### How a job survives a restart

`ImportJob` is the queue. Submitting schedules the pipeline with Next's `after()` (response is
immediate), and `npm run worker` runs the same pipeline for jobs that were queued or interrupted:

```bash
npm run worker     # polls every WORKER_POLL_INTERVAL_MS, reclaims jobs stale for WORKER_STALE_AFTER_MS
```

The same loop also purges trashed recipes whose retention window has passed; the `/trash` page
sweeps on load as well, so deletions happen even when the worker is not running.

A single atomic `updateMany` is the claim, so the website and the worker never process the same
job twice. Compose runs the worker as a second service.

### SSRF protection

Two independent layers, because validating a hostname and then letting the HTTP client resolve it
again is a DNS-rebinding hole:

1. **Per hop URL validation** — http(s) only, no embedded credentials, ports limited to 80/443,
   IP-literal block list, internal hostnames (`localhost`, `*.local`, `*.internal`, `*.lan`,
   `host.docker.internal`, `metadata.google.internal`, …) rejected, re-checked on every redirect.
2. **DNS-pinned lookup** — the undici `Agent` resolves the host itself and refuses the connection
   when any resolved address is private, loopback, link-local, CGNAT, multicast, or metadata
   space. The socket connects to the vetted address, so nothing can be re-pointed afterwards.

Requests are also bounded: ≤ 3 redirects, 10 s deadline, 2 MB body, HTML only.

## Testing

```bash
npm test
```

205 tests. Unit tests cover quantity parsing (including Hebrew fractions), Hebrew date handling,
password hashing, session tokens, the login throttle, all Zod boundary schemas, URL/SSRF guards,
ingredient-line parsing, JSON-LD extraction (including malformed markup), readable-text extraction,
Facebook URL classification / caption ranking / author extraction, the deterministic caption parser
(Hebrew and English fixtures), and the fetcher's redirect/size/timeout/content-type behavior via an
injected `fetch`. Integration tests run real
Prisma queries against a **fresh temporary SQLite database** migrated with the committed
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
- Facebook imports: a public reel caption → 15-ingredient draft with `VIDEO` + reel id provenance, a
  login wall → `CAPTION_UNAVAILABLE` with no draft, an unstructured caption → verbatim caption in the
  notes with a warning, and a caption link → `LINK_FROM_CAPTION` import.

The UI was additionally verified end to end in headless Chrome — login → create a recipe with a
fraction → record a cooking attempt → edit → search → filter → delete, and for imports: submit a
real recipe URL → watch polling flip the job to completed → open the draft → confirm the draft
banner and source link → failure state for a page without structured data → a private URL
rejected in the form → delete the draft. Zero client-side errors. Real-world check: importing
`bbcgoodfood.com/recipes/pasta-salmon-peas` produced an 8-ingredient, 4-step draft with servings
and times; the worker independently imported an orphaned job into a 13-ingredient draft.

## Deployment (home server / Orange Pi)

```bash
cp .env.example .env                  # AUTH_SECRET, SEED_*, APP_BASE_URL
docker compose up -d --build
docker compose exec app npx prisma db seed   # first run only
```

- The SQLite file lives in the `recipe-data` volume (`/data/recipe-library.db`), so rebuilding
  the image never touches your data.
- Migrations run automatically on container start (`prisma migrate deploy`).
- Health: `docker compose ps` shows the container healthy via `/api/health`.
- If the site is reachable from outside the LAN, put it behind HTTPS (Caddy, Tailscale, or a
  reverse proxy). With `NODE_ENV=production` the session cookie is `Secure`, so plain HTTP over
  the internet will not keep you signed in — by design.

### Backup and restore

```bash
# consistent SQLite backup while the app is running
docker compose exec app node -e "const db=require('better-sqlite3')('/data/recipe-library.db'); db.backup('/tmp/backup.db').then(()=>console.log('ok'))"
docker compose cp app:/tmp/backup.db ./recipe-library-$(date +%F).db
```

Restore by stopping the stack, replacing the file inside the volume, and starting again.
For the local (non-Docker) database, copy `prisma/dev.db` while the dev server is stopped.

## Security notes

- Secrets only in `.env` (git-ignored); `.env.example` contains placeholders.
- Passwords: scrypt (N=16384, r=8, p=1) with a per-user salt, stored as a self-describing hash
  and compared with `timingSafeEqual`.
- Sessions: HS256 JWT, httpOnly + `SameSite=Lax` + `Secure` in production, 30-day expiry,
  signed with `AUTH_SECRET` (startup fails loudly if it is missing or too short).
- Login throttle: 5 failures per 15 minutes per username. It is per-process and in memory —
  enough for a personal app, documented as a limitation.
- All input is validated with Zod before it reaches a service; every Server Action re-checks
  the session and re-scopes queries by `ownerId`.
- No external content is fetched yet. When the import pipeline lands, the brief's SSRF rules
  (block private IPs, re-check redirects, size/time limits) and "treat fetched text as data,
  not instructions" must be implemented in the fetch layer, not the domain.

## Known limitations

- One owner only (the schema is multi-user ready; the UI is not).
- Expired trash is purged when the worker runs or when `/trash` is opened; with neither running, a
  trashed recipe lingers a little longer (never the other way around).
- Facebook: captions only, public posts only; comments and private posts need the paste fallback, and
  Facebook can change its markup at any time (that degrades to `PARTIAL`/`CAPTION_UNAVAILABLE`).
- Import supports only pages that publish Schema.org `Recipe` data; JavaScript-rendered pages and
  text-only pages need the AI stage (Phase 3b).
- No `robots.txt` enforcement, no retries/back-off for failed jobs, and no duplicate detection —
  importing the same URL twice creates two drafts until Phase 6.
- Library search/filter/sort happen in the service after loading the owner's recipes. Fine for
  hundreds of recipes; move to SQL/denormalized counters when it matters.
- The login throttle resets on restart.
- No photos, tags/collections, duplicate detection, or URL import yet.
- The Docker image is ~1.6GB because it keeps dev dependencies (the Prisma CLI is needed for
  `migrate deploy` and `db seed`); `output: "standalone"` is the future size optimization.
- `npm audit` reports 3 high-severity advisories in `effect`, pulled in transitively by
  `@prisma/config` (Prisma CLI, dev-time only). No runtime exposure; tracked for the next Prisma
  patch.

## Roadmap

Following the brief, in order:

1. ~~**Phase 3a — deterministic import**~~: job table + worker, URL/SSRF guards, fetcher,
   Schema.org extraction, drafts, import UI. **Done.**
2. **Phase 3b — AI extraction**: `AIRecipeExtractor` behind an interface (Gemini first) using the
   readable-text evidence already stored on jobs, with Zod-validated output, confidence, and a
   review flow for conflicts. Needs a provider key.
3. **Phase 4 — Telegram channel** calling the same import service, allowlisted user IDs.
4. ~~**Phase 5 — Facebook adapter (public caption)**~~ — **done** (comments + Graph API remain). using only officially supported access paths, with graceful
   partial/blocked handling and a paste-text fallback.
5. **Phase 6+** duplicate detection, retry/recovery, second source adapter, video understanding.

## Decisions

Architecture and stack decisions, with trade-offs and revisit triggers, are recorded in
[`docs/adr/0001-initial-architecture.md`](docs/adr/0001-initial-architecture.md) and
[`docs/adr/0002-url-import-pipeline.md`](docs/adr/0002-url-import-pipeline.md) and
[`docs/adr/0003-facebook-adapter.md`](docs/adr/0003-facebook-adapter.md). The original
project brief lives in [`docs/PROJECT_BRIEF_RECIPE_LIBRARY.md`](docs/PROJECT_BRIEF_RECIPE_LIBRARY.md).
