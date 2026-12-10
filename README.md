# Recipe Library · ספר המתכונים

A Hebrew-first personal recipe library. Save a recipe, edit it, and record **every cooking
attempt** with the outcome, rating, notes, and what you changed — so "did this work?" is a
history, not a single forgotten checkbox.

Built as a **modular monolith**: the recipe domain knows nothing about websites, Telegram, or
Facebook, so import channels and source adapters can be layered on without rewrites.

> **Status: Phases 0–2 of the brief.** The website MVP works end to end (manual entry, editing,
> library search/filters, cooking outcomes). Import from URLs, AI extraction, Telegram, Facebook,
> and video are intentionally **not** built yet — see [Roadmap](#roadmap).

---

## What works today

- Single-user login (scrypt password hash + signed, httpOnly session cookie).
- **Library**: search by recipe title *and* ingredient, filter by cooking outcome
  (successful / unsuccessful / not tried yet), sort by newest, recently cooked, or title.
- **Recipe page**: ingredients with quantities and units, ordered preparation steps, times,
  servings, difficulty, notes, original source links.
- **Manual entry + editor**: add, edit, and delete recipes; per-ingredient quantity wording,
  optional flag, and confidence; per-step duration/temperature.
- **"I cooked this"**: outcome (successful / unsuccessful / mixed / not rated), 1–5 rating,
  date, notes, changes made. Full attempt history; the latest attempt drives the badge and filters.
- **Honest unknowns**: unknown quantities, servings, or times stay empty and are listed in a
  "missing information" banner instead of being guessed.

## Screens

| Route | Purpose |
| --- | --- |
| `/login` | Single-user sign-in |
| `/` | Library: list, search, outcome filter, sort |
| `/recipes/new` | Manual recipe entry |
| `/recipes/[id]` | Recipe detail, cooking summary, "I cooked this", history |
| `/recipes/[id]/edit` | Editor |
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
- Cooking outcome lives on `CookingAttempt`, never as a boolean on `Recipe`. The "latest
  outcome" is derived on read.
- `RecipeSource` keeps the original URL, platform, source type, access status, and retrieval
  time — provenance survives edits.
- `Recipe.extractionJson` / `ImportJob.extractionJson` are reserved for raw pipeline output, so a
  future re-import can never silently overwrite the user's edits.
- Enums (`RecipeStatus`, `CookingOutcome`, `AccessStatus`, …) are real Prisma enums; SQLite
  stores them as text and Prisma validates them at the client boundary. `platform` stays a free
  string so new adapters do not need a migration.

## Testing

```bash
npm test
```

59 tests. Unit tests cover quantity parsing, Hebrew date handling, password hashing, session
tokens, the login throttle, and all Zod boundary schemas. Integration tests run real Prisma
queries against a **fresh temporary SQLite database** migrated with the committed migrations, and
cover:

- create/read/update/delete with provenance and ordering,
- `"1/2"` → `0.5` while keeping the original wording; `"חופן"` → unknown,
- search by title and by ingredient, outcome filters, sorting, archived recipes hidden,
- multiple attempts with different outcomes and latest-outcome derivation,
- **ownership isolation**: another user cannot read, update, or delete, and cannot attach a
  cooking attempt,
- cascade deletion of ingredients, steps, sources, and attempts.

The UI was additionally verified end to end in headless Chrome: login → create a recipe with a
fraction → record a cooking attempt → edit → search by ingredient → filter by outcome → delete,
with zero client-side errors.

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

1. **Phase 3 — generic webpage import**: import job table + worker loop, URL validation and
   SSRF guards, webpage fetcher, Schema.org `Recipe` JSON-LD first, readable-text fallback,
   `AIRecipeExtractor` behind an interface (Gemini first), draft recipes with review UI.
2. **Phase 4 — Telegram channel** calling the same import service, allowlisted user IDs.
3. **Phase 5 — Facebook adapter** using only officially supported access paths, with graceful
   partial/blocked handling and a paste-text fallback.
4. **Phase 6+** duplicate detection, retry/recovery, second source adapter, video understanding.

## Decisions

Architecture and stack decisions, with trade-offs and revisit triggers, are recorded in
[`docs/adr/0001-initial-architecture.md`](docs/adr/0001-initial-architecture.md). The original
project brief lives in [`docs/PROJECT_BRIEF_RECIPE_LIBRARY.md`](docs/PROJECT_BRIEF_RECIPE_LIBRARY.md).
