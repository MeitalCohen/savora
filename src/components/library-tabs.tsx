import Link from "next/link";

import { cn } from "@/lib/cn";

export type LibraryTab = {
  label: string;
  href: string;
  active: boolean;
};

/** Underlined tab row used by the library screen (populated and empty variants). */
export function LibraryTabs({ tabs }: { tabs: LibraryTab[] }) {
  return (
    <nav className="flex items-center gap-6 overflow-x-auto border-b border-line">
      {tabs.map((tab) => (
        <Link
          key={`${tab.label}-${tab.href}`}
          href={tab.href}
          aria-current={tab.active ? "page" : undefined}
          className={cn(
            "-mb-px shrink-0 border-b-2 pb-2 text-sm font-medium transition-colors",
            tab.active
              ? "border-accent text-ink"
              : "border-transparent text-muted hover:text-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
