import type { Metadata } from "next";
import Link from "next/link";

import { ActivityList } from "@/components/admin/activity-list";
import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { listActivity } from "@/server/activity/service";
import { getAdminStats } from "@/server/admin/service";
import { requireAdmin } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.admin.title };

export default async function AdminOverviewPage() {
  await requireAdmin();

  const [stats, recent] = await Promise.all([
    getAdminStats(),
    listActivity({ page: 1, pageSize: 10 }),
  ]);

  const cards = [
    {
      label: he.admin.stats.totalUsers,
      value: stats.totalUsers,
      border: "border-s-accent",
      valueClass: "text-accent",
      iconTone: "bg-accent-soft text-accent",
      icon: UsersIcon,
    },
    {
      label: he.admin.stats.activeUsers,
      value: stats.activeUsers,
      border: "border-s-success",
      valueClass: "text-success",
      iconTone: "bg-success-soft text-success",
      icon: CheckIcon,
    },
    {
      label: he.admin.stats.adminUsers,
      value: stats.adminUsers,
      border: "border-s-warning",
      valueClass: "text-warning",
      iconTone: "bg-warning-soft text-warning",
      icon: ShieldIcon,
    },
    {
      label: he.admin.stats.totalRecipes,
      value: stats.totalRecipes,
      border: "border-s-cat-teal",
      valueClass: "text-cat-teal",
      iconTone: "bg-cat-teal-soft text-cat-teal",
      icon: BookIcon,
    },
    {
      label: he.admin.stats.totalImports,
      value: stats.totalImports,
      border: "border-s-cat-blue",
      valueClass: "text-cat-blue",
      iconTone: "bg-cat-blue-soft text-cat-blue",
      icon: ImportIcon,
    },
    {
      label: he.admin.stats.openRequests,
      value: stats.openIssueReports,
      border: "border-s-danger",
      valueClass: "text-danger",
      iconTone: "bg-danger-soft text-danger",
      icon: InboxIcon,
    },
  ];

  const actions = [
    {
      href: "/admin/users",
      label: he.admin.nav.users,
      hint: he.admin.overview.actionHints.users,
      iconTone: "bg-accent-soft text-accent",
      icon: UsersIcon,
    },
    {
      href: "/admin/invites",
      label: he.admin.nav.invites,
      hint: he.admin.overview.actionHints.invites,
      iconTone: "bg-cat-blue-soft text-cat-blue",
      icon: InviteIcon,
    },
    {
      href: "/admin/requests",
      label: he.admin.nav.requests,
      hint: he.admin.overview.actionHints.requests,
      iconTone: "bg-warning-soft text-warning",
      icon: InboxIcon,
    },
    {
      href: "/admin/activity",
      label: he.admin.nav.activity,
      hint: he.admin.overview.actionHints.activity,
      iconTone: "bg-success-soft text-success",
      icon: PulseIcon,
    },
    {
      href: "/admin/ai-usage",
      label: he.admin.nav.aiUsage,
      hint: he.admin.overview.actionHints.aiUsage,
      iconTone: "bg-cat-purple-soft text-cat-purple",
      icon: SparkIcon,
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.subtitle}</p>
      </header>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((card) => (
          <li key={card.label} className={cn("card flex flex-col gap-2 border-s-4 p-4", card.border)}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted">{card.label}</span>
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-lg",
                  card.iconTone,
                )}
              >
                <card.icon className="size-4" />
              </span>
            </span>
            <span className={cn("text-2xl font-semibold tabular-nums", card.valueClass)}>
              {card.value}
            </span>
          </li>
        ))}
      </ul>

      <section className="flex flex-col gap-2">
        <h2 className="section-title">{he.admin.overview.quickActionsTitle}</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {actions.map((action) => (
            <li key={action.href}>
              <Link
                href={action.href}
                className="card flex h-full items-center gap-3 p-4 transition-colors hover:border-accent hover:bg-paper/60"
              >
                <span
                  className={cn(
                    "flex size-11 shrink-0 items-center justify-center rounded-xl",
                    action.iconTone,
                  )}
                >
                  <action.icon className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{action.label}</span>
                  <span className="block text-xs text-muted">{action.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">{he.admin.overview.recentActivity}</h2>
        <Link href="/admin/activity" className="btn-ghost">
          {he.admin.overview.allActivity}
        </Link>
      </div>

      <ActivityList items={recent.items} emptyTitle={he.admin.overview.noActivity} />
    </div>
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

function iconClass(className?: string) {
  return { ...iconProps, className };
}

function UsersIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M9.5 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 5.2a3.3 3.3 0 0 1 0 6.3M18 20a6.4 6.4 0 0 0-2.2-4.9" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="m4.5 12.5 5 5 10-11" />
    </svg>
  );
}

function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M12 3.5 19 6v5.5c0 4.4-2.9 7.4-7 9-4.1-1.6-7-4.6-7-9V6l7-2.5Z" />
    </svg>
  );
}

function BookIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M5 4.5h9.5A2.5 2.5 0 0 1 17 7v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5ZM5 17a2.5 2.5 0 0 1 2.5-2.5H17" />
    </svg>
  );
}

function ImportIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15" />
    </svg>
  );
}

function InboxIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M4 13.5 6.2 5a1.5 1.5 0 0 1 1.4-1h8.8a1.5 1.5 0 0 1 1.4 1L20 13.5v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-5Z" />
      <path d="M4 13.5h4.5l1 2.5h5l1-2.5H20" />
    </svg>
  );
}

function PulseIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
    </svg>
  );
}

function SparkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M12 3.5 14 9l5.5 2L14 13l-2 5.5L10 13l-5.5-2L10 9l2-5.5ZM19 3.5v3M17.5 5h3" />
    </svg>
  );
}

function InviteIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" {...iconClass(className)}>
      <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 4.93M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13 19.07" />
    </svg>
  );
}
