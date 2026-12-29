import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";

import { ImportStatusChip } from "@/components/import-status-chip";
import { Pagination } from "@/components/pagination";
import { formatDate } from "@/lib/dates";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";
import {
  listConversationImports,
  purgeExpiredConversationImports,
} from "@/server/import/conversation/service";
import { listImportHistory } from "@/server/import/service";

export const metadata: Metadata = { title: he.import.historyTitle };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function pageFromParams(params: Record<string, string | string[] | undefined>): number {
  const raw = params.page;
  const parsed = Number.parseInt(Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/**
 * Per-user import history for the last 30 days. Link imports are initiated by the Telegram bot
 * (or the bot API); this page is the human-readable list of their outcomes. The query is
 * owner-scoped, so each user only sees their own imports.
 */
export default async function ImportHistoryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const history = await listImportHistory(user.id, { page: pageFromParams(await searchParams) });
  const conversationImports = await listConversationImports(user.id);

  // Opportunistic sweep, so conversation history is bounded even without the worker or cron.
  after(async () => {
    try {
      await purgeExpiredConversationImports();
    } catch (error) {
      console.error("[import] could not purge expired conversation imports", error);
    }
  });

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-2xl font-semibold text-ink">{he.import.historyTitle}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{he.import.historyHint}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Link href="/settings/telegram" className="btn-primary">
          {he.nav.telegram}
        </Link>
        <Link href="/recipes/new" className="btn-secondary">
          {he.nav.newRecipe}
        </Link>
      </div>

      {history.total > 0 ? (
        <section className="card flex flex-col gap-2 p-5">
          <ul className="flex flex-col divide-y divide-line">
            {history.items.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <ImportStatusChip status={job.status} />
                <Link
                  href={`/import/${job.id}`}
                  dir="ltr"
                  className="max-w-full truncate text-start text-accent underline-offset-2 hover:underline"
                >
                  {job.submittedUrl}
                </Link>
                <span className="ms-auto text-xs text-muted">{formatDate(job.createdAt)}</span>
              </li>
            ))}
          </ul>
          <Pagination
            page={history.page}
            pageCount={history.pageCount}
            buildHref={(page) => (page <= 1 ? "/import" : `/import?page=${page}`)}
          />
        </section>
      ) : (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
          {he.import.historyEmpty}
        </p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="section-title">{he.import.conversation.historyTitle}</h2>
        {conversationImports.length > 0 ? (
          <div className="card flex flex-col gap-2 p-5">
            <ul className="flex flex-col divide-y divide-line">
              {conversationImports.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <span
                    className={
                      item.status === "READY"
                        ? "chip bg-success-soft text-success"
                        : item.status === "FAILED"
                          ? "chip bg-danger-soft text-danger"
                          : item.status === "BLOCKED"
                            ? "chip bg-warning-soft text-warning"
                            : "chip bg-paper text-muted"
                    }
                  >
                    {he.import.conversation.status[item.status]}
                  </span>
                  <Link
                    href={`/import/conversation/${item.id}`}
                    className="text-accent underline-offset-2 hover:underline"
                  >
                    {item.sourceUrl ?? he.import.conversation.sourcePaste}
                  </Link>
                  <span className="text-xs text-muted">
                    {he.import.conversation.candidatesCount(item.candidates.length)} ·{" "}
                    {item.inputKind === "PASTE"
                      ? he.import.conversation.sourcePaste
                      : he.import.conversation.sourceShare}
                  </span>
                  <span className="ms-auto text-xs text-muted">{formatDate(item.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
            {he.import.conversation.historyEmpty}
          </p>
        )}
      </section>
    </div>
  );
}
