import type { MetadataRoute } from "next";

import { he } from "@/lib/i18n/he";

/**
 * Web app manifest for the installable (Android PWA) version of Savora.
 *
 * Served by Next.js at `/manifest.webmanifest`; `src/app/layout.tsx` links it explicitly.
 * The maskable icons are full-bleed green squares so Android can crop them to any launcher shape.
 */
const SHORTCUT_ICON = {
  src: "/icons/icon-192.png",
  sizes: "192x192",
  type: "image/png",
} as const;

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: he.pwa.manifestName,
    short_name: he.app.name,
    description: he.app.tagline,
    lang: "he",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6efe3",
    theme_color: "#f6efe3",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: he.nav.newRecipe,
        url: "/recipes/new",
        icons: [SHORTCUT_ICON],
      },
      {
        name: he.nav.importRecipe,
        url: "/import",
        icons: [SHORTCUT_ICON],
      },
      {
        name: he.nav.shoppingList,
        url: "/shopping-list",
        icons: [SHORTCUT_ICON],
      },
    ],
  };
}
