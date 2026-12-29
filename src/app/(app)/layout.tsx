import { Suspense } from "react";

import Link from "next/link";

import { AppHeader } from "@/components/app-header";
import { OfflineSupport } from "@/components/offline-support";
import { ShoppingBadge } from "@/components/shopping-badge";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <div className="flex min-h-full flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
      >
        {he.nav.skipToContent}
      </a>

      <AppHeader
        shoppingBadge={
          <Suspense fallback={null}>
            <ShoppingBadge ownerId={user.id} />
          </Suspense>
        }
        isAdmin={user.isAdmin}
        avatar={user.avatar}
        displayName={user.displayName}
        username={user.username}
      />

      <OfflineSupport enabled={user.offlineEnabled} />

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-12 pt-6">
        {children}
      </main>

      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-10 pt-2 text-xs text-muted">
        <span>{he.app.tagline}</span>
        <Link
          href="/contact"
          className="font-medium text-accent underline underline-offset-2"
        >
          {he.contact.nav}
        </Link>
      </footer>
    </div>
  );
}
