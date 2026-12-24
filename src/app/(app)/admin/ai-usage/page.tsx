import type { Metadata } from "next";
import Link from "next/link";

import { formatDate, formatDateTime } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireAdmin } from "@/server/auth/current-user";
import { getAiUsageDashboard } from "@/server/ai/usage";

export const metadata: Metadata = { title: he.admin.aiUsage.title };

const numberFormatter = new Intl.NumberFormat("he-IL");

function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return numberFormatter.format(value);
}

function formatCost(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value === 0) return "$0.0000";
  return `$${value.toFixed(value < 0.01 ? 6 : 4)}`;
}

function kindLabel(kind: string): string {
  if (kind === "proposals") return he.admin.aiUsage.kind.proposals;
  if (kind === "extraction") return he.admin.aiUsage.kind.extraction;
  return he.admin.aiUsage.kind.other;
}

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  return `${(ms / 1000).toFixed(2)}s`;
}

export default async function AdminAiUsagePage() {
  await requireAdmin();
  const data = await getAiUsageDashboard();
  const activeDays = data.days.filter((day) => day.calls > 0);

  const cards = [
    { label: he.admin.aiUsage.stats.calls, value: formatNumber(data.totals.calls) },
    { label: he.admin.aiUsage.stats.failedCalls, value: formatNumber(data.totals.failedCalls) },
    { label: he.admin.aiUsage.stats.totalTokens, value: formatNumber(data.totals.totalTokens) },
    { label: he.admin.aiUsage.stats.inputTokens, value: formatNumber(data.totals.inputTokens) },
    { label: he.admin.aiUsage.stats.outputTokens, value: formatNumber(data.totals.outputTokens) },
    {
      label: he.admin.aiUsage.stats.cacheHitTokens,
      value: formatNumber(data.totals.cacheHitTokens),
    },
    {
      label: he.admin.aiUsage.stats.estimatedCost,
      value: formatCost(data.totals.estimatedCostUsd),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.admin.aiUsage.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.admin.aiUsage.subtitle}</p>
      </header>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {cards.map((card) => (
          <li key={card.label} className="card flex flex-col gap-1 p-4">
            <span className="text-xs text-muted">{card.label}</span>
            <span className="text-2xl font-semibold tabular-nums text-ink">{card.value}</span>
          </li>
        ))}
      </ul>

      <section className="flex flex-col gap-2">
        <h2 className="section-title">{he.admin.aiUsage.dailyTitle}</h2>
        {activeDays.length > 0 ? (
          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-paper/60 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.date}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.calls}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.input}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.output}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.cacheHit}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.cost}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {activeDays.map((day) => (
                  <tr key={day.date}>
                    <td className="whitespace-nowrap px-3 py-2 text-ink">{formatDate(`${day.date}T12:00:00Z`)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(day.calls)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(day.inputTokens)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(day.outputTokens)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(day.cacheHitTokens)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatCost(day.estimatedCostUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
            {he.admin.aiUsage.empty}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="section-title">{he.admin.aiUsage.recentTitle}</h2>
        {data.recent.length > 0 ? (
          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-paper/60 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.time}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.user}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.kind}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.model}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.status}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.input}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.output}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.cacheHit}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.cost}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.duration}</th>
                  <th className="px-3 py-2 text-start font-medium">{he.admin.aiUsage.table.import}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.recent.map((event) => (
                  <tr key={event.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{formatDateTime(event.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2">@{event.owner.username}</td>
                    <td className="whitespace-nowrap px-3 py-2">{kindLabel(event.kind)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-muted" dir="ltr">
                      {event.model}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span
                        className={
                          event.status === "SUCCESS"
                            ? "chip bg-success-soft text-success"
                            : "chip bg-danger-soft text-danger"
                        }
                      >
                        {event.status === "SUCCESS"
                          ? he.admin.aiUsage.status.SUCCESS
                          : he.admin.aiUsage.status.FAILED}
                      </span>
                    </td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(event.inputTokens)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(event.outputTokens)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatNumber(event.cacheHitTokens)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatCost(event.estimatedCostUsd)}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-xs text-muted">
                      {formatDuration(event.durationMs)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {event.importId ? (
                        <Link
                          href={`/import/conversation/${event.importId}`}
                          className="text-accent underline-offset-2 hover:underline"
                        >
                          {he.admin.aiUsage.openImport}
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
            <p>{he.admin.aiUsage.empty}</p>
            <p className="mt-1 text-xs">{he.admin.aiUsage.emptyHint}</p>
          </div>
        )}
      </section>

      <p className="max-w-3xl text-xs leading-relaxed text-muted">{he.admin.aiUsage.pricingNote}</p>
    </div>
  );
}
