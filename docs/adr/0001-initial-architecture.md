# ADR 0001 — Initial architecture and stack

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Phase 0–2 (project skeleton, recipe domain, website MVP)
- **Brief:** [`docs/PROJECT_BRIEF_SAVORA.md`](../PROJECT_BRIEF_SAVORA.md)

> **Update (2026-12-26):** the project migrated from SQLite to **PostgreSQL everywhere** and added
> the Netlify + Supabase deployment. Decisions below that mention SQLite, `better-sqlite3`, or the
> single-host SQLite volume are historical; see [NETLIFY_SUPABASE.md](../NETLIFY_SUPABASE.md) and
> [ROADMAP_SAVI_SEPARATION.md](../ROADMAP_SAVI_SEPARATION.md).

## Context

Savora is a single-user, Hebrew-first recipe library with three axes that must stay independent: input
channels (website now, Telegram later), source platforms (generic webpages, later Facebook), and
the recipe domain itself. The first release must be useful with **no** AI and **no** social
platform access: manual entry, editing, search, and recording cooking outcomes.

Constraints that shaped the decisions: one person will operate it on a home Mac and later an
Orange Pi; costs and maintenance should be near-zero; unknown values must never be fabricated;
the stack must be one the owner can maintain without a team.

## Decisions

### D1 — Single Next.js application with shared server modules

**Chosen:** one Next.js app; Server Components + Server Actions for the website, and a
framework-independent service layer in `src/server/**`.

**Alternatives:** (a) pnpm monorepo with a separate Fastify API and a Next.js web app;
(b) Fastify API + Vite SPA.

**Why:** one process, one deploy, one auth mechanism, and the brief's important acceptance
criterion — "the same import service is used by Telegram and the website" — is satisfied by
sharing `src/server/**` rather than by adding an HTTP hop. A separate API is the right answer
when several clients (mobile app, bot fleet) need independent scaling, which is not the case yet.

**Cost:** the API boundary is convention, not a network contract. When Telegram lands it will
import the same service module in-process (a small worker) — no rewrite of the domain.

**Revisit when:** a second deployable process is genuinely needed (background import worker
under real load, or a non-web client), or the website must scale independently.

### D2 — Prisma 7 + SQLite through the `better-sqlite3` driver adapter

**Chosen:** `prisma`/`@prisma/client` 7.10.1, SQLite file, `@prisma/adapter-better-sqlite3`,
committed migrations, `prisma migrate deploy` on container start.

**Why:** Prisma 7 is Rust-free and requires a driver adapter; `better-sqlite3` ships prebuilt
binaries for macOS arm64 and Linux arm64 (the Pi), so the Docker image needs no compiler.
Prisma 8 is currently a release candidate, so the stable minor is pinned.

**Notes/trade-offs:**

- Enums are modelled as Prisma enums (stored as text in SQLite). `platform` stays a string so a
  new adapter never needs a migration.
- Quantities use `Decimal`, not `Float`: kitchen values round-trip exactly. Values cross the
  client boundary as strings.
- Raw extraction payloads are `String` columns holding JSON (SQLite has no native JSON type);
  they are validated with Zod when read back.
- SQLite is single-writer. That is fine for one user; the domain never relies on
  SQLite-specific behavior, so a Postgres move is a datasource + adapter change.

### D3 — Single-user authentication: scrypt + signed session cookie

**Chosen:** one account, scrypt password hash (`scrypt$N$r$p$salt$hash`), HS256 JWT in an
httpOnly `rl_session` cookie (30 days, `SameSite=Lax`, `Secure` in production), plus a
per-username in-memory throttle (5 failures / 15 min).

**Alternatives:** Auth.js/NextAuth (more moving parts than a one-person app needs); no auth with
localhost binding (unsafe the moment the site is exposed).

**Why:** it satisfies "do not expose an unauthenticated personal recipe database" with ~100 lines
and no extra services. Credential checking lives in `authenticate()` — free of cookies and
redirects — so a future Telegram channel can reuse the same rules.

**Cost:** no multi-user UI, no password reset flow, throttle is per-process and resets on
restart. All three are documented limitations, not accidents.

**Revisit when:** a second person joins the library, or the app is exposed publicly enough to
warrant account management and a shared rate-limit store.

### D4 — Hebrew-only UI through one typed dictionary

**Chosen:** `<html lang="he" dir="rtl">`, all strings in `src/lib/i18n/he.ts`, logical CSS
properties (`ms-*`, `me-*`, `start`/`end`).

**Why:** a single locale should not pay for routing and locale negotiation. Because strings are
already in one typed module, adding `next-intl` and a second locale later is mechanical.

**Revisit when:** a second language is actually needed (the brief allows non-Hebrew recipes; a
recipe's own content language is already stored on `Recipe.language`).

### D5 — Cache Components disabled

**Chosen:** `cacheComponents: false` in `next.config.ts` (the create-next-app template enables it).

**Why:** every page reads the session cookie and the database, so every page is dynamic. With
Cache Components enabled, each such read must sit behind an explicit `<Suspense>` boundary and
prerendering validation, which adds structure without user-visible benefit for a private library.
Classic dynamic rendering is predictable here.

**Revisit when:** public, cacheable pages appear (e.g. shared recipe collections).

### D6 — Server Actions instead of a REST API for the website

**Chosen:** mutations are Server Actions; reads happen in Server Components. Both call
`src/server/recipes/service.ts`.

**Why:** fewer round trips, no hand-written API layer, and forms work without client JS. Action
security is handled explicitly: every action calls `requireUser()` and re-scopes queries by
`ownerId`, because Server Actions are reachable via direct POST.

**Cost:** no third-party API surface yet. Phase 3 adds an import API/worker; the domain service
is already the seam for it.

### D7 — Unknown stays unknown (data-shape decisions)

**Chosen:**

- `quantity`, `servings`, times, temperatures are nullable; `null` means "not stated".
- Deterministic parsing only: `"2"` → `2`, `"1/2"` → `0.5` **with the original wording kept**,
  `"½"` → `0.5` with wording kept, and anything ambiguous (`"חופן"`, `"2-3"`, `"לפי הטעם"`)
  stores text and leaves the numeric field `null`.
- A second additive field, `servingsText`, preserves non-numeric servings ("4-6") instead of
  forcing a number.
- `Recipe.status` starts at `NEEDS_REVIEW` for imported drafts; manual entries default to `READY`.
- Missing fields are surfaced in a banner on the recipe page rather than blocking saves.

**Why:** this is the brief's hardest rule ("never present AI guesses as facts"), and it applies
just as much to hand-entered text as to future AI output.

### D8 — Cooking outcome is an event stream

**Chosen:** `CookingAttempt` rows (outcome, rating, date, notes, changes). "Latest outcome" and
"last successful" are derived on read; the library's outcome filter uses the latest attempt.

**Why:** the brief is explicit that one recipe can succeed once and fail later. A boolean on
`Recipe` would be a data loss bug waiting to happen.

**Cost:** filtering by outcome happens in the service after loading the owner's recipes (fine for
hundreds of recipes). A denormalized `latestOutcome` column is the optimization if the library
grows into the thousands.

### D9 — No extraction tables yet, but the seams exist

**Chosen:** `ImportJob`, `InputChannel`, `ImportStage`, `AccessStatus`, `SourceType`, and
`Recipe.extractionJson` exist in the schema; `ExtractionEvidence` and AI providers do not.

**Why:** the schema keeps the audit trail open (raw extraction is stored separately from the
edited recipe) without building a table with no writer. The brief itself says not to let evidence
tables delay the first working version.

### D10 — System fonts, no network at build time

**Chosen:** a Hebrew-capable system font stack in `globals.css`; no `next/font/google`.

**Why:** an offline/air-gapped `docker build` on the Pi must succeed, and system fonts render
Hebrew well on macOS and Linux. If a brand font is wanted later, self-host it.

### D11 — Docker Compose on the home server, SQLite in a volume

**Chosen:** multi-stage `Dockerfile` (Debian slim, `npm ci`, `prisma generate`, `next build`),
`docker compose` with a named volume for `/data`, migrations applied on start, health probe at
`/api/health`.

**Why:** "copy the generated `deploy/` folder (or the repo), `docker compose up -d --build`, done"
is the maintenance target for a home Pi; `npm run deploy:prepare` builds that self-contained folder
with the website, bot, worker, and Compose files but without tests. The image keeps dev
dependencies because the Prisma CLI is needed for `migrate deploy`; `output: "standalone"` is the
documented future size optimization.

**Cost:** larger image (~1GB) than a standalone build, and the container runs as root with a
root-owned volume. Acceptable for a private LAN appliance; tighten if it ever faces the internet.

### D12 — Tests run against a real, disposable SQLite database

**Chosen:** Vitest; `vitest.config.ts` creates a unique temp DB file, runs
`prisma migrate deploy` once, and every test file gets the same database with `fileParallelism:
false`. Unit tests cover pure logic (parsing, hashing, tokens, schemas); integration tests cover
service + Prisma behavior, ownership isolation, and cascade deletes.

**Why:** mocking Prisma would hide exactly the bugs that matter here (cascade behavior, Decimal
handling, scoping). A temp file keeps the dev database untouched and needs no testcontainers.

## Consequences

- Fast path to a genuinely usable product with no AI cost and no platform access.
- The website, and later Telegram, share one domain path; adapters and channels stay outside it.
- Known gaps: single user, in-memory throttle, in-service filtering, no import/worker yet.
- Security work deferred by design (SSRF guard, untrusted-content rules, size/time limits) is
  scheduled with the Phase 3 fetch layer where it belongs — not bolted onto the domain.
