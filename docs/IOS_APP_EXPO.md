# Savora on iOS with Expo (Expo Go feasibility and plan)

**Status:** the personal-use **Expo Go WebView shell is implemented** in [`mobile/`](../mobile/README.md)
(Option B). The native-screens client (Option A) and App Store distribution remain unimplemented.
**Last updated:** 2026-12-29

Savora today ships on Android as an installable **PWA**: the Next.js website installed by Chrome
via `/manifest.webmanifest` + the service worker. There is no native Android project and no
Capacitor/React Native dependency. This document evaluates building a real iOS app with the
**Expo** toolchain, including what **Expo Go** can and cannot do.

## Short answer

- **Expo Go is a development/preview sandbox, not a distribution channel.** It is the Expo app on
  the App Store that runs a React Native project's JavaScript on a physical iPhone (scan a QR code
  from `npx expo start`). You cannot ship an app to end users "with Expo Go", and Expo Go cannot
  submit anything to the App Store.
- **Decision (personal use, 2026-12-29): Option B — an Expo Go WebView shell.** [`mobile/`](../mobile/README.md)
  is an Expo project that shows the existing website in a WebView. It opens in Expo Go on a personal
  iPhone with no backend work and no Apple account. Expo Go + Metro must be running whenever it is
  opened; it is a preview runtime, not an installable build.
- A publishable iOS app needs an **Expo (React Native) project** built with **EAS Build** (cloud,
  no Mac required) or Xcode, then distributed through TestFlight / the App Store. That requires the
  **Apple Developer Program** ($99/year) and App Store review.
- **Savora cannot be imported into an Expo app as-is.** The product is a server-rendered Next.js
  app using Server Actions and server-side services. An Expo app with native screens is a separate
  React Native client, so it also needs a **first-party mobile HTTP API** (today the only
  user-scoped HTTP surface is the bot API with a shared `BOT_API_TOKEN` and an explicit `userId`,
  plus the recipes-only MCP server). The implemented WebView shell avoids that by rendering the
  existing website.
- Feasible for a native client? **Yes**, but that (Option A) is a new client + API project, not a
  small wrapper. See [Options](#options) and [Phased plan](#phased-plan).

## What Expo Go is (and is not)

| | |
| --- | --- |
| What it is | A prebuilt iOS/Android app containing the Expo SDK's native modules and a JS runtime. It fetches your project's JS bundle over LAN/tunnel from Metro (`npx expo start`) and runs it. |
| Good for | Fast iteration on an iPhone: UI, navigation (`expo-router`), `fetch`, `expo-secure-store`, `expo-sqlite`, haptics, images, `react-native-webview`, and any module bundled into Expo Go. No Mac or Apple Developer account needed for this preview. |
| Cannot do | Run custom native code you add (a native module not in Expo Go). Run remote push notifications (needs a development build + APNs). Ship to end users. Be accepted by App Store review. |
| Version caveat | The App Store build of Expo Go supports **one Expo SDK version at a time** (the latest it was built for). Pin the project's `expo` dependency to that SDK; an old Expo Go will refuse a newer project. |
| Network caveat | The phone and the dev machine must reach each other. On restricted Wi-Fi use `npx expo start --tunnel`. |

When the project needs any native module outside Expo Go (remote push, background tasks, widgets,
share extension, etc.), switch to an **Expo development build** (`npx expo run:ios` on a Mac, or
cloud `eas build --profile development --platform ios`). The JS code stays the same; only the
runtime changes.

## Why the current website cannot simply be loaded into Expo

- The website's UI is Next.js App Router + React Server Components + Server Actions + RTL Tailwind
  ([`src/app`](../src/app), [`src/components`](../src/components)). None of that is reusable in
  React Native (no DOM).
- Business logic lives in server-side services ([`src/server`](../src/server)) that read Prisma
  directly. They are reusable **on the server**, not in the phone.
- Web auth is a `rl_session` cookie — a signed HS256 JWT with `sub` (user id), `sv`
  (`sessionVersion`) and a 30-day expiry ([`session.ts`](../src/server/auth/session.ts),
  [`session-token.ts`](../src/server/auth/session-token.ts)). A phone app should not depend on
  cookie plumbing in React Native's `fetch`.
- HTTP APIs today:
  - `/api/bots/*` — bot/integration API; auth is a **shared** `BOT_API_TOKEN` plus an explicit
    `userId`. This must never be embedded in a client app (the token would grant access to every
    user's data).
  - `/api/mcp` — MCP over Streamable HTTP with per-user OAuth (recipes only); not a UI-oriented
    REST API.
  - `/api/offline/snapshot` — cookie-authenticated full snapshot for the web offline reader.
  - Everything else the website does goes through Server Actions, not HTTP endpoints.

## Options

| Option | What it is | Preview in Expo Go | Effort | App Store |
| --- | --- | --- | --- | --- |
| **C. PWA (no Expo)** | Keep the website; add iOS "Add to Home Screen" guidance and safe-area fixes | n/a | Small (hours) | No (home-screen install only); no Apple account |
| **B. Expo WebView shell** | Expo project containing `react-native-webview` loading `APP_BASE_URL` | Yes — **implemented in [`mobile/`](../mobile/README.md)** | Small (done) | Possible but risky: Apple Guideline 4.2 "minimum functionality" may reject a pure website wrapper unless native features (push, offline, share) are added |
| **A. Expo React Native client** | New native UI app + first-party mobile API | Yes for most MVP screens; dev build needed for push/extra native modules | Large (weeks) | Yes, after review |

- If the goal is only "Savora usable from an iPhone home screen", **Option C** is by far the
  cheapest and needs no Expo at all.
- If the goal is an actual App Store listing or native push/UI, **Option A** is the honest path;
  Expo Go is the day-to-day development environment, EAS Build the release pipeline.
- Option B is worth it only if you need an App Store presence quickly and plan to add native value
  (e.g. push notifications, offline storage, share extension) to reduce review risk.

**Implemented (personal use):** Option B in [`mobile/`](../mobile/README.md) — an Expo SDK 58
(`expo` ~58.1.5, React Native 0.88, `react-native-webview` 14.0.1) WebView shell. It needs no
`/api/mobile/*` endpoints because the website itself handles login and all features inside the
WebView.

## Implemented: personal-use Expo Go shell (Option B)

[`mobile/`](../mobile/README.md) is a small Expo project (TypeScript, single screen):

- `App.tsx` — restores the saved server address (AsyncStorage), shows the setup screen or the
  WebView, routes links (same-host stays in the app, including http -> https redirects;
  external/`mailto:`/`tel:` open in the system browser), and handles load errors, iOS swipe-back,
  pull-to-refresh, and Android hardware back.
- `components/SetupScreen.tsx` — first-launch address entry with Hebrew copy; accepts `host:port`
  (assumed `http://`) or a full web URL.
- `components/ErrorScreen.tsx` — retry / change-server overlay when the site cannot be loaded.
- `lib/server-url.ts` — URL normalization; `lib/theme.ts` — website colors.

Run it:

```bash
# repo root — make Savora reachable from the phone on the same Wi-Fi (or use the default tunnel)
npm run local -- --lan --no-tunnel     # APP_BASE_URL = http://<Mac-LAN-IP>:<APP_PORT>
cd mobile
npm install                            # once
npx expo start                         # scan the QR with the iPhone Camera -> opens in Expo Go
```

- Optional: copy `mobile/.env.example` to `mobile/.env` and set `EXPO_PUBLIC_APP_URL` to pre-fill
  the address screen.
- The address is saved on the device; `localhost` on the phone does not reach the Mac. Allow the
  iOS Local Network permission prompt for Expo Go on first use.
- No login/API code was added: the website's session cookie (`rl_session`) is kept by the WebView,
  and every feature (imports, folders, shopping lists, admin, MCP settings) works as it does on the
  website.
- Limits of this shell: Expo Go + Metro must be running to open it; offline saving is unavailable
  (the website exposes it only in the standalone PWA); exports/downloads may open in the system
  browser; no push notifications/widgets/share extension. See [`mobile/README.md`](../mobile/README.md).

This is enough for personal iPhone use and intentionally skips App Store review. An app that
launches without a computer needs Option A or a development/production build (see
[Shipping to iPhones](#shipping-to-iphones)).

## Recommended target architecture (Option A)

```
iPhone (Expo / React Native, expo-router)
        │  HTTPS + Authorization: Bearer <per-user token>
        ▼
Next.js app on Netlify (existing)
  /api/mobile/*           ← new first-party REST endpoints
  src/server/*            ← existing domain services (reused unchanged)
  Prisma → PostgreSQL
```

### Auth for the first-party client

- Add `POST /api/mobile/auth/login` (username/password) that verifies with the existing
  `authenticate` code and returns a **per-device bearer token**. The simplest version reuses the
  existing signed session JWT as the bearer token: it already carries `sub` + `sv`, expires after
  30 days, and every request can reuse the existing DB check of `sessionVersion` and account
  status so password changes / disabling revoke it. A dedicated mobile token table is the upgrade
  path if per-device revocation (logout one phone) is needed.
- Store the token in **`expo-secure-store`** (iOS Keychain), never in plain AsyncStorage. Never
  embed `BOT_API_TOKEN`, `AUTH_SECRET`, or `MCP_OAUTH_SIGNING_KEY` in the app.
- API routes are already excluded from the web auth gate in
  [`src/proxy.ts`](../src/proxy.ts); the new endpoints enforce their own bearer auth and return JSON
  errors, not redirects.
- CSRF is a non-issue for bearer-token requests (no cookies sent).

### Endpoints the mobile client needs (proposal)

| Area | Endpoints | Reuses |
| --- | --- | --- |
| Auth / profile | `POST /auth/login`, `GET /me`, update profile / email / password | `src/server/auth/*`, profile services |
| Library | `GET /recipes` (search, folder, favorites, outcome, sort, page), `GET /recipes/:id` | recipes service + DTOs |
| Recipe writes | `POST /recipes`, `PATCH /recipes/:id`, `DELETE` (trash), `POST .../restore`, `POST .../approve`, `POST .../cook` | recipes service |
| Folders / shares | folders CRUD, share by email, list shares | categories service |
| Shopping lists | lists CRUD, items add/check/remove/clear, add recipe ingredients | shopping-list service |
| Imports | `POST /imports` (URL), `GET /imports/:id`, conversation import (paste / share link) | import services (larger surface; can land after v1) |
| Offline | `GET /offline/snapshot` (bearer auth instead of cookie), `PATCH /me/offline-enabled` | `buildOfflineSnapshot` in [`src/server/offline/service.ts`](../src/server/offline/service.ts); snapshot shape is [`src/lib/offline/types.ts`](../src/lib/offline/types.ts) |

The server-side services already validate input with Zod and enforce ownership; the mobile
endpoints should be thin wrappers over them (same pattern as [`src/app/api/bots`](../src/app/api/bots)).

### Mobile app shape

- New `mobile/` folder (Expo + TypeScript + `expo-router`), separate from the Next.js app. Reuse
  only pure TypeScript shared by both (Zod schemas, quantity/category constants, offline snapshot
  types) — not React components.
- Screens for a first version: login, library (search/filter/sort/pagination), recipe detail
  (ingredients, steps, favorite, cook form, share via iOS share sheet), folders, shopping lists,
  profile/settings. Imports and admin can follow.
- Offline reading: store the snapshot JSON in `expo-sqlite` (or AsyncStorage for a v0) using the
  same snapshot endpoint/shape as the web reader. No service worker on native.
- Push notifications (optional): `expo-notifications` + APNs; requires a development/production
  build, an Apple push key, and server-side sending. The web app has no push today, so this would be
  new backend work too.

## Using Expo Go day to day

The app lives in [`mobile/`](../mobile/README.md). After the first setup:

```bash
cd mobile
npx expo install --check        # align modules with the project's SDK
npx expo start                  # prints a QR code
# scan the QR with the iPhone Camera -> opens in Expo Go
npx expo start --tunnel         # when the phone cannot reach the dev machine on LAN
```

- Expo Go loads the JS bundle from your machine; the Savora address shown in the WebView must be
  reachable from the phone. Use the public HTTPS `APP_BASE_URL` (Netlify deploy or a tunnel to the
  local Next.js dev server) or the Mac's LAN address (`npm run local -- --lan --no-tunnel`), not
  `localhost`.
- After adding any module not bundled in Expo Go (e.g. remote push, a custom native view), create a
  development build and install it on the device instead:

```bash
npx expo run:ios                          # local, requires macOS + Xcode
# or cloud:
npx eas-cli build --profile development --platform ios
```

- Expo Go is fine for reviewing UI and flows with the team. It is **not** a way to hand the app to
  non-developer users (family, friends): they would need the Expo Go app and a running dev server,
  or a real build installed via TestFlight.
- On a **physical iPhone**, Expo Go requires both the Expo Go app and Expo CLI to be signed in to
  the same Expo account. If the phone shows "signed in to Expo Go as X but not signed in to Expo
  CLI", run `npx expo login` on the computer (verify with `npx expo whoami`), then press **Try
  Again** in Expo Go. See
  <https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/>.

## Shipping to iPhones

1. **Register an Apple Developer Program account** ($99/year) and an App Store Connect app record
   with a bundle id (e.g. `com.savora.recipes`). Free personal-team signing works only via Xcode on
   a Mac and expires after 7 days — not suitable.
2. **Build with EAS** (Expo Application Services): cloud macOS builders, no Mac required.
   `eas build --platform ios --profile production`, then `eas submit --platform ios` (or upload
   with Transporter/Xcode).
3. **TestFlight** for testers, then **App Store review** for public or unlisted distribution.
4. **App Store requirements to plan for:**
   - **Guideline 4.2 (minimum functionality):** a pure web wrapper risks rejection; native offline,
     push, share-sheet, or widgets help justify the app.
   - **Guideline 5.1.1(v) (account deletion):** if the app lets people create accounts, it must
     let them delete their account in the app. Savora now offers self-service account removal on
     the profile page ([`src/server/auth/account.ts`](../src/server/auth/account.ts)), which
     removes the user's data, marks the account inactive, and clears the device-local offline
     copy. Since the Expo Go app is a webview wrapper, the profile page is reachable in it.
   - **Privacy:** privacy policy URL and App Privacy answers; no third-party tracking is present
     today, so no App Tracking Transparency prompt should be needed.
   - **Demo account** for the reviewer: Savora is a private, approval-based library, so provide
     review credentials and a note in App Review Information.
   - **Sign in with Apple** is not required because there is no third-party/social login.
   - **Export compliance:** HTTPS-only app; answer the standard encryption question in App Store
     Connect.

## Phased plan (estimates, not commitments)

The phases below describe **Option A** (the native-screens client) and have not been started.
Option B (the personal-use Expo Go shell) is implemented in [`mobile/`](../mobile/README.md).

| Phase | Work | Where | Rough effort |
| --- | --- | --- | --- |
| 0. Spike | `mobile/` Expo app + bearer login + library list + recipe detail, reviewed in Expo Go on a physical iPhone | `mobile/`, new `/api/mobile/auth/*`, `/api/mobile/recipes*` | 2–4 days |
| 1. Read parity | folders, shopping lists, profile, search/filter/sort/pagination, cook form, offline snapshot + local storage | `mobile/`, `/api/mobile/*` | ~1 week |
| 2. Write parity | recipe create/edit/trash/restore/approve, shopping-list mutations, shares; imports after | `mobile/`, `/api/mobile/*` | ~1 week |
| 3. Native polish | push notifications (if wanted), share sheet, deep links, icons/splash, offline refresh, accessibility/RTL checks | `mobile/`, possibly server push sender | ~1 week |
| 4. Release | EAS production builds, TestFlight, App Store metadata, review iterations | EAS / App Store Connect | ~1 week + review |

Total for a solid v1 without the full import pipeline: roughly 3–5 weeks of focused work, before
App Store review back-and-forth. The import flows (URL pipeline UI, conversation import) are the
largest remaining piece and can be added later.

## Open decisions

1. ~~Is an **App Store listing** actually needed?~~ Resolved for now: personal use via Expo Go
   (Option B, implemented).
2. ~~**Option A (native Expo client)** or **Option B (WebView shell)**?~~ Resolved: Option B for
   personal use; Option A remains the path if an App Store listing is wanted later.
3. Scope of v1: library + recipe + cook + shopping list? imports? push? admin?
4. Who owns the Apple Developer account and the Expo/EAS organization?
5. Per-device logout/revocation: reuse session JWT, or add a mobile token table?
6. Which Expo SDK/RN version to target (must match the Expo Go build used for preview)? Currently
   Expo SDK 58 in [`mobile/package.json`](../mobile/package.json).

## References

- Mobile shell: [`mobile/README.md`](../mobile/README.md), [`mobile/App.tsx`](../mobile/App.tsx),
  [`mobile/components`](../mobile/components), [`mobile/lib`](../mobile/lib).
- PWA today: [`src/app/manifest.ts`](../src/app/manifest.ts), [`public/sw.js`](../public/sw.js),
  [`src/lib/pwa/install.ts`](../src/lib/pwa/install.ts), [`src/lib/offline`](../src/lib/offline),
  [`public/icons`](../public/icons).
- Web auth: [`src/server/auth/session.ts`](../src/server/auth/session.ts),
  [`src/server/auth/session-token.ts`](../src/server/auth/session-token.ts),
  [`src/proxy.ts`](../src/proxy.ts).
- Existing HTTP surface: [`docs/API.md`](API.md), [`docs/mcp.md`](mcp.md).
- Offline snapshot: [`src/app/api/offline/snapshot/route.ts`](../src/app/api/offline/snapshot/route.ts),
  [`src/server/offline/service.ts`](../src/server/offline/service.ts),
  [`src/lib/offline/types.ts`](../src/lib/offline/types.ts).
- Expo docs: <https://docs.expo.dev/get-started/start-developing/> (Expo Go),
  <https://docs.expo.dev/build/introduction/> (EAS Build),
  <https://docs.expo.dev/submit/ios/> (submitting to App Store).
