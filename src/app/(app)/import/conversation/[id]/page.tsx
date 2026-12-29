import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";

import { ConversationProgress } from "@/components/conversation-progress";
import { ConversationReview } from "@/components/conversation-review";
import { he } from "@/lib/i18n/he";
import { buildReportHref } from "@/lib/report-link";
import { requireUser } from "@/server/auth/current-user";
import { getConversationImport } from "@/server/import/conversation/service";
import { recoverPendingConversationImport } from "@/server/maintenance/service";

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: he.import.conversation.reviewTitle };

function failureHint(code: string | null): string {
  if (code === "CONVERSATION_UNAVAILABLE") return he.import.conversation.unavailableHint;
  if (code === "NO_CONVERSATION_RECIPE") return he.import.conversation.noRecipeHint;
  if (code === "AI_EXTRACTION_FAILED") return he.import.conversation.aiFailedHint;
  return he.import.failedHint;
}

export default async function ConversationImportPage({ params }: PageProps) {
  const user = await requireUser();
  const { id } = await params;
  const conversationImport = await getConversationImport(user.id, id);
  if (!conversationImport) notFound();

  const pending =
    conversationImport.status === "QUEUED" || conversationImport.status === "RUNNING";
  const failed =
    conversationImport.status === "FAILED" || conversationImport.status === "BLOCKED";

  // The progress component refreshes this page while the import is pending; reclaim the job here
  // if its original background handler died (the processor's claim prevents duplicate work).
  if (pending) after(() => recoverPendingConversationImport(conversationImport.id));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href="/recipes/new"
          className="text-muted underline underline-offset-2 hover:text-accent"
        >
          {he.import.conversation.backToNew}
        </Link>
        <Link
          href="/import"
          className="text-muted underline underline-offset-2 hover:text-accent"
        >
          {he.import.conversation.backToHistory}
        </Link>
      </div>

      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-ink">
          {failed
            ? he.import.conversation.failedTitle
            : he.import.conversation.reviewTitle}
        </h1>
        <p className="text-sm text-muted">{he.import.conversation.reviewHint}</p>
        <p className="text-xs text-muted">
          {conversationImport.inputKind === "PASTE"
            ? he.import.conversation.sourcePaste
            : he.import.conversation.sourceShare}
          {conversationImport.sourceUrl ? (
            <>
              {" · "}
              <a
                href={conversationImport.sourceUrl}
                target="_blank"
                rel="noreferrer noopener"
                dir="ltr"
                className="text-accent underline underline-offset-2"
              >
                {conversationImport.sourceUrl}
              </a>
            </>
          ) : null}
        </p>
      </header>

      {pending ? <ConversationProgress stage={conversationImport.stage} /> : null}

      {failed ? (
        <section className="card flex flex-col gap-3 p-5">
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {conversationImport.errorMessage ?? he.import.failedTitle}
          </p>
          <p className="text-sm leading-relaxed text-muted">
            {failureHint(conversationImport.errorCode)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/recipes/new" className="btn-primary">
              {he.import.conversation.backToNew}
            </Link>
            <Link href="/recipes/new" className="btn-secondary">
              {he.import.conversation.manualFallback}
            </Link>
            <Link
              href={buildReportHref({
                source: "CONVERSATION_IMPORT",
                category: "BUG",
                subject: he.contact.conversationErrorSubject,
                errorCode: conversationImport.errorCode,
                errorMessage: conversationImport.errorMessage,
                pageUrl: `/import/conversation/${conversationImport.id}`,
              })}
              className="btn-ghost"
            >
              {he.contact.reportError}
            </Link>
          </div>
        </section>
      ) : null}

      {conversationImport.status === "READY" ? (
        <>
          <p className="text-sm font-medium text-ink">
            {conversationImport.candidates.length === 0
              ? he.import.conversation.noCandidates
              : he.import.conversation.foundCount(conversationImport.candidates.length)}
          </p>
          {conversationImport.candidates.length === 0 ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/recipes/new" className="btn-primary">
                {he.import.conversation.backToNew}
              </Link>
              <Link href="/recipes/new" className="btn-secondary">
                {he.import.conversation.manualFallback}
              </Link>
            </div>
          ) : (
            <ConversationReview conversationImport={conversationImport} />
          )}
        </>
      ) : null}
    </div>
  );
}
