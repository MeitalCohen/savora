import type { Metadata, Viewport } from "next";
import Script from "next/script";

import { he } from "@/lib/i18n/he";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: he.app.name,
    template: `%s · ${he.app.name}`,
  },
  description: he.app.tagline,
  // Private library: keep it out of search engines even if it is ever exposed.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf7f2" },
    { media: "(prefers-color-scheme: dark)", color: "#12100d" },
  ],
};

/**
 * Runs before first paint so a dark-mode user never sees a white flash. An explicit choice in
 * localStorage wins; otherwise the OS preference decides.
 */
const themeInitScript = `(function(){try{var k="savora-theme";var s=localStorage.getItem(k);var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" className="h-full" suppressHydrationWarning>
      <body className="flex min-h-full flex-col antialiased">
        <Script id="savora-theme-init" strategy="beforeInteractive">
          {themeInitScript}
        </Script>
        {children}
      </body>
    </html>
  );
}
