import type { Metadata } from "next";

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" className="h-full">
      <body className="flex min-h-full flex-col antialiased">{children}</body>
    </html>
  );
}
