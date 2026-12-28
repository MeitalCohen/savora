"use client";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { toggleTheme } from "@/lib/theme";

/**
 * Light/dark switch.
 *
 * The icon and label are chosen with the `dark:` variant instead of React state, so the
 * server-rendered markup and the first client render always match. The class itself was already
 * set before paint by the root layout script.
 */
export function ThemeToggle({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn("nav-icon", className)}
      aria-label={he.theme.toggle}
      title={he.theme.toggle}
    >
      <MoonIcon className="size-5 dark:hidden" />
      <SunIcon className="hidden size-5 dark:block" />
    </button>
  );
}

/** Full-width account-menu row that switches between light and dark mode. */
export function ThemeMenuToggle() {
  return (
    <button
      type="button"
      role="menuitem"
      aria-label={he.theme.toggle}
      title={he.theme.toggle}
      onClick={toggleTheme}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-sm font-medium text-ink hover:bg-paper focus-visible:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
    >
      <MoonIcon className="size-5 text-muted dark:hidden" />
      <SunIcon className="hidden size-5 text-muted dark:block" />
      <span className="dark:hidden">{he.theme.dark}</span>
      <span className="hidden dark:inline">{he.theme.light}</span>
    </button>
  );
}

function MoonIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M20.5 14.2A8.6 8.6 0 0 1 9.8 3.5a8.6 8.6 0 1 0 10.7 10.7Z" />
    </svg>
  );
}

function SunIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4" />
    </svg>
  );
}
