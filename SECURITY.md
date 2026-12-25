# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Use GitHub's private vulnerability reporting from the repository's **Security** tab
("Report a vulnerability"), or open a draft advisory at:

https://github.com/MeitalCohen/savora/security/advisories/new

Include the affected area, reproduction steps, impact, and any suggested fix. This is a personal
project, so an initial response may take a few days; please allow time to investigate before
disclosing publicly.

## Supported versions

Only the latest commit on `main` receives security fixes.

## Scope

In scope:

- authentication, sessions, password reset, account disabling/deletion, and admin-only actions
- access-control / ownership boundaries (website, bot API, MCP, folder sharing)
- the URL import pipeline: SSRF/DNS-rebinding protections, redirect handling, and parser resource use
- bot API and MCP authentication (shared token, OAuth 2.1, personal tokens)
- accidental secret exposure in the repository or its history

Out of scope:

- issues that require a compromised device, browser, or hosting account
- social engineering
- vulnerability reports about test fixtures or documentation placeholders
- dependency advisories without a practical exploit path in this application

## Automated scanning

- **Code scanning:** CodeQL for JavaScript/TypeScript on pushes, pull requests, and a weekly schedule
  ([workflow](.github/workflows/codeql.yml)).
- **Dependency review:** blocks pull requests that introduce high/critical vulnerable dependencies
  ([workflow](.github/workflows/dependency-review.yml)). Requires the repository's **Dependency
  graph** to be enabled in Settings → Code security and analysis.
- **Dependency updates/alerts:** Dependabot for npm, GitHub Actions, and Docker
  ([config](.github/dependabot.yml)). Requires **Dependency graph** and Dependabot alerts/security
  updates to be enabled. Routine major npm upgrades are intentionally left for manual migrations.
- **Scheduled audit:** `npm audit` runs weekly and on pushes to `main`; the full report is written
  to the job summary and uploaded as an artifact, and the job fails only on **critical** advisories
  ([workflow](.github/workflows/npm-audit.yml)).
- **Secret scanning / push protection:** enabled in the repository's Code security settings.
  Never commit `.env`; use `.env.example` placeholders, and rotate any secret that is ever exposed.

## Handling secrets

The app reads secrets only from server-side environment variables (`.env` for Docker/local,
Netlify environment variables for the hosted app, the worker host's `.env`). `.env.example`
contains placeholders that are rejected at runtime. Database connection strings (`DATABASE_URL`,
`DIRECT_URL`, including Supabase URLs) are secrets: keep them server-side, never in `NEXT_PUBLIC_*`
or the repository. If a real credential is ever committed, treat it as compromised: rotate it, then
remove it from history if needed.
