import Link from "next/link";

import { he } from "@/lib/i18n/he";
import { logoutAction } from "@/server/auth/actions";
import { requireUser } from "@/server/auth/current-user";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <div className="flex min-h-full flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-20 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
      >
        {he.nav.skipToContent}
      </a>

      <header className="sticky top-0 z-10 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
          <Link href="/" className="text-base font-semibold text-ink">
            {he.app.name}
          </Link>

          <nav aria-label={he.nav.library} className="ms-auto flex flex-wrap items-center gap-1">
            <Link href="/" className="btn-ghost">
              {he.nav.library}
            </Link>
            <Link href="/?favorites=1" className="btn-ghost" title={he.favorite.onlyFavorites}>
              <span aria-hidden="true">★</span> {he.favorite.nav}
            </Link>
            <Link href="/import" className="btn-ghost">
              {he.nav.importRecipe}
            </Link>
            <Link href="/recipes/new" className="btn-primary">
              {he.nav.newRecipe}
            </Link>
            <form action={logoutAction}>
              <button type="submit" className="btn-ghost">
                {he.nav.logout}
              </button>
            </form>
          </nav>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        {children}
      </main>

      <footer className="mx-auto w-full max-w-5xl px-4 pb-8 pt-2 text-xs text-muted">
        {user.displayName} · {he.app.tagline}
      </footer>
    </div>
  );
}
