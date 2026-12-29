# Savora mobile (Expo Go, personal use)

A thin Expo (React Native) shell that shows the Savora website in a WebView. It exists so Savora
can be opened from an iPhone inside **Expo Go** without an Apple Developer account, an App Store
listing, or a second backend: the app loads the existing website, including login, recipes,
folders, shopping lists, imports, and profile settings.

This is **not** a native reimplementation. See [`docs/IOS_APP_EXPO.md`](../docs/IOS_APP_EXPO.md)
for the trade-offs and the path to a real App Store build.

## Run it

1. Install **Expo Go** on the iPhone (App Store).
2. Install the mobile dependencies once:

   ```bash
   cd mobile
   npm install
   ```

3. Make sure Savora is reachable from the phone. Either:

   - run it locally on the same Wi-Fi and bind it to the LAN:
     `npm run local -- --lan --no-tunnel` (from the repo root), then use
     `http://<Mac-LAN-IP>:<APP_PORT>`; or
   - run the default tunnel (`npm run local`, public HTTPS URL); or
   - use the deployed Savora URL.

   `localhost` on the phone means the phone itself — never use it.

4. Start Metro and scan the QR code with the iPhone Camera (it opens in Expo Go):

   ```bash
   npx expo start
   ```

   The phone and the Mac must be on the same network. If the network blocks LAN discovery, use
   `npx expo start --tunnel`.

5. On first launch, type the Savora address (or pre-fill it by copying `.env.example` to
   `.env` and setting `EXPO_PUBLIC_APP_URL` before starting). It is saved on the device.

The iPhone may ask to allow **Local Network** access for Expo Go — allow it.

## What it does

- `App.tsx` — restores the saved server address, shows the setup screen or the WebView, handles
  load errors, and routes links:
  - links to the same host stay inside the WebView (including an http -> https redirect);
  - external links (`http(s)` to another site, `mailto:`, `tel:`) open in the system browser;
  - `target="_blank"` uses the same rules.
- `components/SetupScreen.tsx` — first-launch server address entry.
- `components/ErrorScreen.tsx` — retry / change server when the site cannot load.
- `lib/server-url.ts` — URL normalization (`host:port` defaults to `http://`).
- `lib/theme.ts` — colors matching the website's light theme.

Useful controls: iOS swipe-back walks the WebView history; pull down to refresh; Android hardware
back works in Expo Go too.

## Limitations of the Expo Go shell

- **Expo Go and the Metro dev server must be running** whenever the app is opened. This is a
  development preview, not an installable build. (A development/production build removes that
  requirement; see the iOS/Expo plan.)
- **Offline saving is not available** — the website only offers it in the installed standalone PWA,
  and a WebView tab is not standalone. The app still works while online.
- **Exports/downloads** may open in the system browser instead of downloading inside the app.
- **No push notifications, widgets, or share extension** (they would need native modules and a
  development build).
- Login uses the website's normal session cookie inside the WebView; your Expo Go WebView keeps it
  between launches.

## Troubleshooting

- **Expo Go says "you're signed in to Expo Go as X but not signed in to Expo CLI"** — on a
  physical iPhone, Expo Go requires the computer's Expo CLI to be signed in to the **same Expo
  account** as the Expo Go app. Run `npx expo login` in `mobile/`, then press **Try Again** in
  Expo Go (or restart `npx expo start` if you switched accounts). Check with
  `npx expo whoami`. This is an Expo Go requirement, not a Savora error. See
  <https://docs.expo.dev/troubleshooting/expo-go-sign-in-required/>.
- **`npm install` fails with `EPERM ... ~/.npm/_cacache`** — the npm cache has root-owned files.
  Fix once with `sudo chown -R $(id -u):$(id -g) ~/.npm`.

## Verify

```bash
cd mobile
npm run typecheck
npx expo export --platform ios --output-dir /tmp/savora-mobile-export
```
