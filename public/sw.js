/* Savora offline service worker.
 *
 * - Caches the standalone /offline reader shell and its build assets.
 * - Navigations stay network-first while online; when the network is unavailable they are
 *   redirected to /offline?path=<original path> so the cached reader can render the right view.
 * - Never intercepts API calls or non-GET requests.
 */
const CACHE_VERSION = "v1";
const CACHE_PREFIX = "savora-offline-";
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`;
const ASSET_CACHE = `${CACHE_PREFIX}assets-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE_ICONS = [
  "/savora-icon.png",
  "/favicon.ico",
  "/icon.png",
  "/apple-icon.png",
];
const IS_DEV = new URL(self.location.href).searchParams.has("dev");
// Set by the page before it removes the registration, so a still-controlling worker stops
// caching requests while the old document is alive. Reset when a fresh worker is installed.
let offlineDisabled = false;

const FALLBACK_HTML = `<!doctype html>
<html lang="he" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Savora — אין חיבור לאינטרנט</title>
  </head>
  <body style="font-family: system-ui, sans-serif; background: #f6efe3; color: #3d3329; padding: 24px;">
    <h1>אין חיבור לאינטרנט</h1>
    <p>העותק המקומי של ספר המתכונים עוד לא נשמר במכשיר הזה. התחברו לאינטרנט פעם אחת, הפעילו את שמירת המתכונים בפרופיל ונסו שוב.</p>
  </body>
</html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE && key !== ASSET_CACHE,
          )
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  const port = event.ports[0];
  if (data.type === "DISABLE_OFFLINE") {
    offlineDisabled = true;
    if (port) port.postMessage({ ok: true });
    return;
  }

  if (data.type !== "WARM_OFFLINE") return;
  event.waitUntil(
    precacheShell()
      .then(() => port && port.postMessage({ ok: true }))
      .catch(() => port && port.postMessage({ ok: false })),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (offlineDisabled) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API routes (including the offline snapshot itself) always go to the network.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(event, request, url));
    return;
  }

  if (isCacheableAsset(url.pathname)) {
    event.respondWith(
      IS_DEV ? networkFirst(request) : cacheFirst(request),
    );
  }
});

async function handleNavigation(event, request, url) {
  const isOfflineRoute = url.pathname === OFFLINE_URL;

  try {
    const response = await fetch(request);

    // Keep the cached reader shell fresh while online.
    if (isOfflineRoute && response.ok) {
      const copy = response.clone();
      event.waitUntil(cacheShellHtml(copy).catch(() => undefined));
    }

    return response;
  } catch {
    if (isOfflineRoute) {
      const cached = await caches.match(OFFLINE_URL);
      if (cached) return cached;
      return new Response(FALLBACK_HTML, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }

    // Send the browser to the cached reader, preserving where the user was going.
    const offlineUrl = new URL(OFFLINE_URL, self.location.origin);
    offlineUrl.searchParams.set("path", `${url.pathname}${url.search}`);
    return Response.redirect(offlineUrl.toString(), 302);
  }
}

async function precacheShell() {
  if (offlineDisabled) return;
  const shellCache = await caches.open(SHELL_CACHE);
  if (offlineDisabled) {
    await caches.delete(SHELL_CACHE);
    return;
  }
  if (await shellCache.match(OFFLINE_URL)) return;

  const response = await fetch(OFFLINE_URL, {
    cache: "reload",
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error(`Offline shell fetch failed: ${response.status}`);
  if (offlineDisabled) return;
  await cacheShellHtml(response);
}

async function cacheShellHtml(response) {
  if (offlineDisabled) return;
  const html = await response.clone().text();
  const shellCache = await caches.open(SHELL_CACHE);
  await shellCache.put(OFFLINE_URL, response);
  if (offlineDisabled) return;
  await cacheAssetsFromHtml(html);
}

async function cacheAssetsFromHtml(html) {
  if (offlineDisabled) return;
  const urls = new Set();
  const attributePattern = /(?:src|href)="([^"]+)"/g;
  const staticPattern = /\/_next\/static\/[^"'\\\s)]+/g;

  let match;
  while ((match = attributePattern.exec(html)) !== null) {
    urls.add(match[1].replace(/&amp;/g, "&"));
  }
  while ((match = staticPattern.exec(html)) !== null) {
    urls.add(match[0]);
  }
  for (const icon of PRECACHE_ICONS) urls.add(icon);

  const assetCache = await caches.open(ASSET_CACHE);
  await Promise.all(
    [...urls].map(async (rawUrl) => {
      let target;
      try {
        target = new URL(rawUrl, self.location.origin);
      } catch {
        return;
      }
      if (target.origin !== self.location.origin) return;
      if (!isCacheableAsset(target.pathname)) return;

      if (!IS_DEV && (await assetCache.match(target.toString()))) return;

      try {
        const response = await fetch(target.toString(), {
          credentials: "same-origin",
        });
        if (response.ok && !offlineDisabled) {
          await assetCache.put(target.toString(), response);
        }
      } catch {
        // A single missing asset must not prevent the shell from being cached.
      }
    }),
  );
}

function isCacheableAsset(pathname) {
  return pathname.startsWith("/_next/static/") || PRECACHE_ICONS.includes(pathname);
}

async function cacheFirst(request) {
  if (offlineDisabled) return fetch(request);
  const cache = await caches.open(ASSET_CACHE);
  if (offlineDisabled) {
    await caches.delete(ASSET_CACHE);
    return fetch(request);
  }
  const cached = await cache.match(request);
  if (cached) return cached;
  return fetchAndCache(request, cache);
}

async function networkFirst(request) {
  if (offlineDisabled) return fetch(request);
  const cache = await caches.open(ASSET_CACHE);
  if (offlineDisabled) {
    await caches.delete(ASSET_CACHE);
    return fetch(request);
  }
  try {
    return await fetchAndCache(request, cache);
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

async function fetchAndCache(request, cache) {
  const response = await fetch(request);
  if (response.ok && !offlineDisabled) {
    await cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
}
