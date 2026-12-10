import type { Metadata } from "next";

import { he } from "@/lib/i18n/he";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: he.app.name,
    template: `%s · ${he.app.name}`,
  },
  description: he.app.tagline,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" className="h-full">
      <body className="flex min-h-full flex-col antialiased">{children}</body>
    </html>
  );
}
