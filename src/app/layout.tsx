import type { Metadata, Viewport } from "next";
import Script from "next/script";

import { IconTooltipLayer } from "@/components/icon-tooltip-layer";
import { PwaSupport } from "@/components/pwa-support";
import { he } from "@/lib/i18n/he";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: he.app.name,
    template: `%s · ${he.app.name}`,
  },
  description: he.app.tagline,
  applicationName: he.app.name,
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: he.app.name,
    statusBarStyle: "default",
  },
  // Private library: keep it out of search engines even if it is ever exposed.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  // Light is the default regardless of the OS preference; dark is opt-in from the account menu.
  themeColor: "#f6efe3",
};

/**
 * Runs before first paint so a chosen dark theme never flashes light. Light is the default: only
 * an explicit "dark" in localStorage turns dark mode on.
 */
const themeInitScript = `(function(){try{var k="savora-theme";var s=localStorage.getItem(k);var d=s==="dark";var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",d?"#39352f":"#f6efe3");}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" className="h-full" suppressHydrationWarning>
      <body className="flex min-h-full flex-col antialiased">
        <Script id="savora-theme-init" strategy="beforeInteractive">
          {themeInitScript}
        </Script>
        <PwaSupport />
        {children}
        <IconTooltipLayer />
      </body>
    </html>
  );
}
