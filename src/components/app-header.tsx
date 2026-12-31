/* eslint-disable @next/next/no-html-link-for-pages */
"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { clearOfflineData } from "@/lib/offline/client";
import { logoutAction } from "@/server/auth/actions";

import { AppMark } from "./app-mark";
import { PwaInstallMenuItem } from "./pwa-install";
import { ThemeMenuToggle } from "./theme-toggle";
import { UserAvatar } from "./user-avatar";

/**
 * Responsive app header.
 *
 * On phones the eight legacy nav links used to wrap into three dense rows. Now the important
 * actions (home, help, account, menu) stay on one compact bar and the rest live in a large-target
 * panel. The light/dark switch lives in the account menu.
 *
 * Primary links are plain anchors on purpose: they always work inside in-app browsers (the link
 * from Savi opens in Telegram's webview) and every tap fetches the current library, including
 * recipes that the bot imported in the background while this tab was open.
 */
export function AppHeader({
  shoppingBadge,
  isAdmin,
  avatar,
  displayName,
  username,
}: {
  /** Server-rendered shopping-list count; streams in via Suspense instead of blocking the shell. */
  shoppingBadge?: ReactNode;
  isAdmin: boolean;
  avatar: string | null;
  displayName: string;
  username: string;
}) {
  const [open, setOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const isFoldersPage = pathname === "/folders" || Boolean(pathname?.startsWith("/folders/"));
  const isActiveLink = (href: string) =>
    href === "/"
      ? pathname === "/"
      : Boolean(pathname === href || pathname?.startsWith(`${href}/`));

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountOpen]);

  const links: Array<{ href: string; label: string; icon: ReactNode; badge?: ReactNode }> = [
    { href: "/", label: he.nav.library, icon: <HomeIcon className="size-5" /> },
    { href: "/folders", label: he.nav.categories, icon: <FolderIcon className="size-5" /> },
    {
      href: "/shopping-list",
      label: he.nav.shoppingList,
      icon: <CartIcon className="size-5" />,
      badge: shoppingBadge,
    },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 py-2">
        <a
          href="/"
          className="flex min-w-0 items-center gap-2 rounded-xl py-1 text-base font-bold text-ink"
        >
          <AppMark className="size-8 shrink-0" />
          <span className="truncate">{he.app.name}</span>
        </a>

        <div className="ms-auto flex items-center gap-0.5">
          {/* One-tap path back to the library on phones, even while the menu is closed. */}
          <a
            href="/"
            className="nav-icon md:hidden"
            aria-label={he.nav.library}
            title={he.nav.library}
          >
            <HomeIcon className="size-5" />
          </a>

          {/* Contact / report an issue: always one tap away, on every page. */}
          <a
            href="/contact"
            className="nav-icon"
            aria-label={he.contact.nav}
            title={he.contact.nav}
          >
            <HelpIcon className="size-5" />
          </a>

          {/* Clicking the avatar opens the account menu: profile or sign out. */}
          <div ref={accountRef} className="relative">
            <button
              type="button"
              className="nav-icon"
              aria-label={he.nav.account}
              aria-haspopup="menu"
              aria-expanded={accountOpen}
              title={he.nav.account}
              onClick={() => {
                setOpen(false);
                setAccountOpen((value) => !value);
              }}
            >
              <UserAvatar
                avatar={avatar}
                displayName={displayName}
                username={username}
                className="size-7 text-sm"
              />
            </button>

            {accountOpen ? (
              <div
                role="menu"
                aria-label={he.nav.account}
                className="absolute end-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-lg shadow-black/10"
              >
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold text-ink">{displayName}</p>
                  <p dir="ltr" className="truncate text-start text-xs text-muted">
                    @{username}
                  </p>
                </div>
                <a
                  href="/settings/profile"
                  role="menuitem"
                  onClick={() => setAccountOpen(false)}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-paper focus-visible:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                >
                  <UserIcon className="size-5 text-muted" />
                  {he.nav.profile}
                </a>
                <a
                  href="/settings/telegram"
                  role="menuitem"
                  onClick={() => setAccountOpen(false)}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-paper focus-visible:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                >
                  <SendIcon className="size-5 text-muted" />
                  {he.nav.telegram}
                </a>
                <a
                  href="/settings/mcp"
                  role="menuitem"
                  onClick={() => setAccountOpen(false)}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-paper focus-visible:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                >
                  <KeyIcon className="size-5 text-muted" />
                  {he.nav.mcp}
                </a>
                {isAdmin ? (
                  <a
                    href="/admin"
                    role="menuitem"
                    onClick={() => setAccountOpen(false)}
                    className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-paper focus-visible:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
                  >
                    <ShieldIcon className="size-5 text-muted" />
                    {he.nav.admin}
                  </a>
                ) : null}
                <PwaInstallMenuItem onDone={() => setAccountOpen(false)} />
                <div className="mt-1 border-t border-line pt-1">
                  <ThemeMenuToggle />
                </div>
                <form
                  role="none"
                  className="mt-1 border-t border-line pt-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (loggingOut) return;
                    setLoggingOut(true);
                    // Explicit sign-out also removes the device-local recipe copy. Skip that
                    // cleanup while offline: sign-out itself cannot complete without the server,
                    // and the cached copy is still what lets the user read recipes right now.
                    const cleanup = navigator.onLine
                      ? clearOfflineData().catch(() => undefined)
                      : Promise.resolve();
                    void cleanup.finally(() => {
                      void logoutAction().catch(() => undefined);
                    });
                  }}
                >
                  <button
                    type="submit"
                    role="menuitem"
                    disabled={loggingOut}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-danger hover:bg-danger-soft focus-visible:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-danger disabled:opacity-60"
                  >
                    <LogoutIcon className="size-5" />
                    {he.nav.logout}
                  </button>
                </form>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="nav-icon md:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? he.nav.closeMenu : he.nav.menu}
            title={open ? he.nav.closeMenu : he.nav.menu}
            onClick={() => {
              setAccountOpen(false);
              setOpen((value) => !value);
            }}
          >
            {open ? <CloseIcon className="size-5" /> : <MenuIcon className="size-5" />}
          </button>

          <nav aria-label={he.nav.library} className="hidden items-center gap-0.5 md:flex">
            {links.map((link) => {
              const active = isActiveLink(link.href);
              return (
                <a
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn("btn-ghost relative px-3", active && "text-ink")}
                >
                  {link.label}
                  {link.badge}
                  {active ? (
                    <span
                      aria-hidden
                      className="absolute inset-x-3 -bottom-2 h-0.5 rounded-full bg-accent"
                    />
                  ) : null}
                </a>
              );
            })}
            <a
              href="/recipes/new"
              className={cn("ms-1", isFoldersPage ? "btn-secondary" : "btn-primary")}
            >
              {he.nav.newRecipe}
            </a>
          </nav>
        </div>
      </div>

      {open ? (
        <div id="mobile-nav" className="border-t border-line bg-surface md:hidden">
          <nav
            aria-label={he.nav.library}
            className="mx-auto grid w-full max-w-5xl grid-cols-2 gap-2 px-4 py-3"
          >
            {links.map((link) => {
              const active = isActiveLink(link.href);
              return (
                <a
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "flex min-h-12 items-center gap-2 rounded-xl border px-3 text-sm font-medium text-ink active:border-accent",
                    active ? "border-accent bg-accent-soft" : "border-line bg-paper",
                  )}
                >
                  <span className="text-muted">{link.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{link.label}</span>
                  {link.badge}
                </a>
              );
            })}

            <a
              href="/recipes/new"
              onClick={() => setOpen(false)}
              className="col-span-2 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-sm font-semibold text-on-accent"
            >
              <PlusIcon className="size-5" />
              {he.nav.newRecipe}
            </a>
          </nav>
        </div>
      ) : null}
    </header>
  );
}

const iconProps = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

function HomeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M3.5 10.5 12 3.5l8.5 7M5.5 9.5V20h13V9.5M9.5 20v-5.5h5V20" />
    </svg>
  );
}

function FolderIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-10Z" />
    </svg>
  );
}

function UserIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

function SendIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M21 3.5 10.5 14M21 3.5l-6.5 17-4-6.5-6.5-4L21 3.5Z" />
    </svg>
  );
}

function KeyIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <circle cx="8" cy="15" r="3.5" />
      <path d="M10.5 12.5 19 4M15 8l2.5 2.5M12.5 10.5 15 13" />
    </svg>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M3.5 4.5h2.2l2.1 10.3h9.8l2-7.3H6.3M9.5 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2ZM17.5 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />
    </svg>
  );
}

function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M12 3.5 19 6v5.5c0 4.4-2.9 7.4-7 9-4.1-1.6-7-4.6-7-9V6l7-2.5Z" />
    </svg>
  );
}

function HelpIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.7 9.5a2.3 2.3 0 1 1 3.9 1.7c-.9.7-1.6 1.1-1.6 2.3M12 16.9h.01" />
    </svg>
  );
}

function MenuIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function LogoutIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconProps} className={className}>
      <path d="M14.5 4.5h-8a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h8M10 12h10M16.5 8.5 20 12l-3.5 3.5" />
    </svg>
  );
}
