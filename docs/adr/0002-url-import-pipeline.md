# ADR 0002 — URL import pipeline (Phase 3, deterministic slice)

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Phase 3 steps 1–5 and 7–8 (job model, URL/SSRF guards, fetcher, Schema.org extraction, draft creation, import UI)
- **Supersedes nothing.** Extends [ADR 0001](0001-initial-architecture.md).

## Context

The website MVP works and the domain is stable, so the first import channel can be built:
paste a recipe URL, get an editable draft. The brief requires deterministic extraction before
AI, hard SSRF protection, provenance, and "never fabricate" semantics. It also requires that a
source adapter failure never takes down the app, and that the recipe domain stays free of
platform code.

Two constraints shaped this slice:

1. **No AI yet.** The AI provider is a separable decision (key, model, cost, prompt). The
   pipeline must be useful and honest without it.
2. **One process, no new infrastructure.** No Redis, no queue service, no second deployable
   beyond the existing container.

## Decisions

### D1 — `ImportJob` is the queue; `after()` starts work, the worker finishes it

`submitImport()` validates the URL and persists a `QUEUED` job before any network call. The
Server Action then schedules `processImportJob()` with Next's `after()`, so the HTTP response is
immediate and the status page can poll.

`after()` is explicitly best-effort in the Next docs (no retries, lost on crash/restart), so the
same pipeline runs from `npm run worker` (`scripts/worker.ts`, also a Compose service). The
worker claims `QUEUED` jobs and `RUNNING` jobs older than `WORKER_STALE_AFTER_MS`.

Both callers share **one atomic claim**:

```ts
updateMany({ where: { id, OR: [{ status: "QUEUED" }, { status: "RUNNING", updatedAt: { lt: staleBefore } }] },
            data: { status: "RUNNING", stage: "VALIDATE_URL" } })
```

Only the caller whose `count === 1` proceeds, so the app and the worker can never process the
same job twice. This is the "persisted job table and a worker loop" from the brief, without
BullMQ/Redis; retries and recovery metrics remain Phase 6.

**Trade-off:** two processes write one SQLite file. Writes are tiny and sequential; better-sqlite3
serialises them. **Revisit when** import volume or concurrency grows.

### D2 — SSRF defence in two layers, with the DNS answer pinned

1. `validateImportUrl()` runs on the submitted URL **and on every redirect hop**: http(s) only,
   no embedded credentials, ports limited to 80/443, IP-literal hosts checked against a block
   list, and internal-looking hostnames rejected (`localhost`, `*.local`, `*.internal`,
   `*.lan`, `host.docker.internal`, `metadata.google.internal`, …).
2. `createSafeLookup()` is installed as the undici `Agent`'s `connect.lookup`. Every resolved
   address is checked with `net.BlockList` (private, CGNAT, loopback, link-local, multicast,
   documentation, ULA, IPv4-mapped) and **any** blocked answer refuses the connection.

Why the second layer matters: validating the hostname and then letting the HTTP client resolve
it again is a time-of-check/time-of-use hole (DNS rebinding). Because the socket connects to the
address the lookup returned, there is no second resolution to race.

**Cost:** the app can no longer fetch `localhost`, which also means integration tests inject the
fetcher rather than calling a local server. That is a deliberate, tested trade-off.

### D3 — Fetch policy is explicit and bounded

Redirects ≤ 3 (each re-validated), 10 s deadline (`IMPORT_TIMEOUT_MS`), 5 MB body cap
(`IMPORT_MAX_BYTES`, raised from 2 MB on 2026-12-16; checked via `content-length` *and* while
streaming), HTML content types
only, an honest `SavoraBot` user agent (`IMPORT_USER_AGENT`), no cookies, no auth, no
retries.

**Not implemented: `robots.txt` enforcement.** Rationale: this is a single-user archive where
the owner requests one page at a time — the opposite of crawling — and blocking on robots rules
would make the feature unpredictable for its actual use. It is recorded as a known limitation;
if this ever becomes multi-user or bulk, robots handling belongs in this layer, not the domain.

### D4 — Schema.org first and only (for now); readable text is evidence, not a source

Extraction order is deterministic: JSON-LD `Recipe` (including `@graph`, arrays of types,
`mainEntity`, schema.org URLs, broken-script tolerance). If none is present the job fails with
the stable code `NO_STRUCTURED_RECIPE`, and the readable-text extractor's output is stored in
`ImportJob.extractionJson` as evidence for the future AI stage.

The pipeline therefore never guesses: **no JSON-LD means no draft**, plus a clear message and a
manual-entry fallback. When the AI provider lands it slots into the same stage (`EXTRACT`) behind
an `AIRecipeExtractor` interface, and this evidence is exactly its input.

### D5 — Draft mapping preserves the source, including its ambiguity

- Drafts are always created with `status = NEEDS_REVIEW`; the recipe page shows a "this is a
  draft" banner and the existing missing-information list.
- Unknown values stay unknown: a missing `recipeYield`/time leaves the field empty instead of
  being inferred; `"חופן מלח"` becomes `name = "מלח"`, `unit = "חופן"`, `quantity = NULL`, which
  the UI renders back as the original wording.
- Ingredient lines are split deterministically (`parseIngredientLine`): leading quantity
  (integer, decimal, fraction, mixed fraction, range, ⅛ glyphs) followed by a unit from a
  Hebrew/English lexicon, remainder is the name. Ranges (`"2-3"`) and unknown words stay text.
- `HowToSection` names are kept as the step's `notes` instead of being merged into the text.
- `inLanguage` (codes or names) and `<html lang>` decide the recipe language, defaulting to `he`.

### D6 — Evidence is written as the pipeline advances

`ImportJob.extractionJson` is updated at each stage transition (final URL, HTTP status, bytes,
redirects, JSON-LD counts, text excerpt, warnings). A job that dies mid-flight therefore still
explains where it stopped. On success, `Recipe.extractionJson` keeps the raw extracted object
separately from the user's edits, and the `RecipeSource` row records the page title and author.

### D7 — The website reads jobs through the same service as any future channel

`submitImport` / `getImportJob` / `listRecentImportJobs` take an `ownerId`, so Telegram will call
exactly these functions with `inputChannel: "TELEGRAM"`. The UI polls `/import/[id]` with
`router.refresh()` every 1.5 s (no extra API route), and "retry" creates a **new** job so the
failed attempt stays visible as history.

## Consequences

- Imports are honest: a page without structured data fails loudly instead of producing a
  half-invented recipe.
- Crash-safe enough for a home server: a restart mid-import leaves a reclaimable job, not a
  lost request.
- No AI cost, and the AI decision stays deferred without blocking the feature.
- Known gaps, all deliberate: no `robots.txt` handling, no JS-rendered pages (no browser), no
  paste-text fallback yet, no Facebook/Instagram adapter, no duplicate detection, failure
  classification is coarse (one error code per job), and the worker has no metrics or back-off
  beyond a fixed poll interval.

## Update (2026-12-16) — visible page text and microdata are extraction sources; 5 MB cap

- Generic web imports now extract in three layers: JSON-LD Recipe, Schema.org microdata / simple
  RDFa, then visible page text parsed by the same deterministic section parser used for captions.
  This does not relax "never invent": only recognized headings/lines become fields, drafts stay
  `NEEDS_REVIEW`, and missing values stay empty. D4's "no JSON-LD means no draft" is superseded.
- The text extractor removes comment areas and common chrome; when the first `<article>` yields no
  recipe it retries the whole noise-stripped `<body>` (themes that put comments/sidebars in the
  first article). Checkbox bullets (`▢`, `☐`, …) are stripped like `-`/`•`.
- The default body cap rose from 2 MB to 5 MB (`IMPORT_MAX_BYTES`), because real recipe blogs and
  Facebook post pages routinely serve 3–3.6 MB of HTML; the timeout, redirect, and content-type
  limits are unchanged.
- Evidence gains `microdataRecipes`, the chosen `method` (`JSONLD` / `MICRODATA` / `PAGE_TEXT`),
  and `textScope` (`main` / `body`).
- Still out of scope: JS-rendered recipes, `robots.txt`, AI extraction, and sites that block the
  fetcher's honest user agent.
