"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";
import { requestOfflineSync } from "@/lib/offline/client";
import {
  discardConversationCandidateAction,
  saveConversationCandidateAction,
} from "@/server/import/conversation/actions";
import { applyPatches } from "@/server/import/conversation/diff";
import type {
  ConversationCandidateDto,
  ConversationImportDto,
} from "@/server/import/conversation/service";

const CARD_TONES = [
  {
    bar: "bg-sky-500",
    header: "bg-sky-50/70 dark:bg-sky-950/20",
    badge: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  },
  {
    bar: "bg-emerald-500",
    header: "bg-emerald-50/70 dark:bg-emerald-950/20",
    badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  },
  {
    bar: "bg-amber-500",
    header: "bg-amber-50/70 dark:bg-amber-950/20",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  },
  {
    bar: "bg-violet-500",
    header: "bg-violet-50/70 dark:bg-violet-950/20",
    badge: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  },
  {
    bar: "bg-rose-500",
    header: "bg-rose-50/70 dark:bg-rose-950/20",
    badge: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
  },
  {
    bar: "bg-indigo-500",
    header: "bg-indigo-50/70 dark:bg-indigo-950/20",
    badge: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  },
] as const;

function warningLabel(warning: string): string {
  switch (warning) {
    case "no_ingredients":
      return he.import.conversation.noIngredients;
    case "no_instructions":
      return he.import.conversation.noSteps;
    case "ai_extracted":
      return he.import.conversation.aiExtracted;
    default:
      return warning;
  }
}

function statusLabel(candidate: ConversationCandidateDto): string | null {
  if (candidate.status === "SAVED") return he.import.conversation.saved;
  if (candidate.status === "DISCARDED") return he.import.conversation.discarded;
  return null;
}

function amountText(ingredient: { quantity: string; unit: string }): string {
  return [ingredient.quantity, ingredient.unit].filter((part) => part.trim() !== "").join(" ");
}

function CandidateCard({
  importId,
  candidate,
  defaultOpen,
  totalCandidates,
}: {
  importId: string;
  candidate: ConversationCandidateDto;
  defaultOpen: boolean;
  totalCandidates: number;
}) {
  const router = useRouter();
  const [cardOpen, setCardOpen] = useState(defaultOpen);
  const multi = totalCandidates > 1;
  const tone = CARD_TONES[candidate.position % CARD_TONES.length]!;
  const lastIndex = Math.max(0, candidate.versions.length - 1);
  const [versionIndex, setVersionIndex] = useState(
    candidate.selectedVersion !== null && candidate.selectedVersion <= lastIndex
      ? candidate.selectedVersion
      : lastIndex,
  );
  const [acceptedIds, setAcceptedIds] = useState<Set<string>>(
    () => new Set(candidate.proposals.filter((p) => p.status === "ACCEPTED").map((p) => p.id)),
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const version = candidate.versions[versionIndex] ?? candidate.versions[lastIndex];
  if (!version) return null;

  const acceptedProposals = candidate.proposals.filter(
    (proposal) => acceptedIds.has(proposal.id) && proposal.patches.length > 0,
  );
  const previewValues = applyPatches(
    version.values,
    acceptedProposals.flatMap((proposal) => proposal.patches),
  );

  const toggleProposal = (id: string) => {
    setAcceptedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const save = async () => {
    if (saving || discarding) return;
    setError(null);
    setSaving(true);
    try {
      const result = await saveConversationCandidateAction({
        importId,
        candidateId: candidate.id,
        versionIndex,
        acceptedProposalIds: [...acceptedIds],
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      requestOfflineSync();
      router.refresh();
    } catch {
      setError(he.import.conversation.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    if (saving || discarding) return;
    setError(null);
    setDiscarding(true);
    try {
      const result = await discardConversationCandidateAction({
        importId,
        candidateId: candidate.id,
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
    } catch {
      setError(he.errors.genericBody);
    } finally {
      setDiscarding(false);
    }
  };

  const isPending = candidate.status === "PENDING";
  const hasVariants = candidate.versions.some((item) => item.kind === "variant");
  const showChangeBanner = candidate.versions.length > 1;
  const warnings = [...new Set([...candidate.warnings, ...version.warnings])];

  return (
    <article className="card flex flex-col overflow-hidden">
      {multi ? <div className={cn("h-1.5 w-full", tone.bar)} aria-hidden="true" /> : null}
      <header className={cn("flex flex-wrap items-start gap-3 p-5", multi && tone.header)}>
        <button
          type="button"
          aria-expanded={cardOpen}
          title={cardOpen ? he.import.conversation.collapseRecipe : he.import.conversation.expandRecipe}
          onClick={() => setCardOpen((open) => !open)}
          className="flex min-w-0 flex-1 items-start gap-2 rounded-xl text-start transition-colors hover:text-accent"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            {multi ? (
              <span className={cn("chip w-fit", tone.badge)}>
                {he.import.conversation.recipeNumber(candidate.position + 1)}
              </span>
            ) : null}
            <span className="block text-lg font-semibold text-ink">{candidate.title}</span>
            <span className="block text-xs text-muted">
              {version.values.ingredients.length} {he.import.conversation.ingredientsLabel} ·{" "}
              {version.values.steps.length} {he.import.conversation.stepsLabel}
            </span>
          </span>
          <ChevronIcon open={cardOpen} />
          <span className="sr-only">
            {cardOpen ? he.import.conversation.collapseRecipe : he.import.conversation.expandRecipe}
          </span>
        </button>
        {statusLabel(candidate) ? (
          <span
            className={cn(
              "chip",
              candidate.status === "SAVED"
                ? "bg-success-soft text-success"
                : "bg-paper text-muted",
            )}
          >
            {statusLabel(candidate)}
          </span>
        ) : null}
      </header>

      {cardOpen ? (
        <div className="flex flex-col gap-4 border-t border-line p-5">
      {warnings.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {warnings.map((warning) => (
            <span key={warning} className="chip bg-warning-soft text-warning">
              {warningLabel(warning)}
            </span>
          ))}
        </div>
      ) : null}

      {showChangeBanner ? (
        <div className="rounded-xl bg-accent-soft px-3 py-2 text-sm text-accent">
          {hasVariants ? he.import.conversation.variantDetected : he.import.conversation.changeDetected}
        </div>
      ) : null}

      {candidate.versions.length > 1 ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={he.import.conversation.reviewTitle}>
            {candidate.versions.map((item, index) => {
              const active = index === versionIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setVersionIndex(index)}
                  className={cn(
                    "rounded-xl border px-3 py-1.5 text-sm transition-colors",
                    active
                      ? "border-accent bg-accent-soft font-medium text-accent"
                      : "border-line text-muted hover:bg-paper hover:text-ink",
                  )}
                >
                  {he.import.conversation.versionLabel(index + 1)}
                  {item.kind === "variant" ? ` · ${he.import.conversation.variantBadge}` : ""}
                  {index === lastIndex ? ` · ${he.import.conversation.latestBadge}` : ""}
                </button>
              );
            })}
          </div>
          {version.changeSummary.length > 0 ? (
            <ul className="list-inside list-disc text-xs leading-relaxed text-muted">
              {version.changeSummary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {candidate.proposals.length > 0 ? (
        <section className="flex flex-col gap-2 rounded-xl border border-line bg-paper/60 p-3">
          <h3 className="text-sm font-semibold text-ink">
            {he.import.conversation.changeProposalsTitle}
          </h3>
          {candidate.proposals.map((proposal) => {
            const accepted = acceptedIds.has(proposal.id);
            return (
              <div key={proposal.id} className="flex flex-col gap-1.5 border-t border-line pt-2 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">{proposal.title}</p>
                    {proposal.summary ? (
                      <p className="mt-0.5 text-xs leading-relaxed text-muted">{proposal.summary}</p>
                    ) : null}
                    {proposal.patches.length === 0 ? (
                      <p className="mt-0.5 text-xs text-muted">
                        {he.import.conversation.changeProposalNoPatch}
                      </p>
                    ) : null}
                  </div>
                  {isPending ? (
                    <button
                      type="button"
                      aria-pressed={accepted}
                      onClick={() => toggleProposal(proposal.id)}
                      className={cn(
                        "rounded-xl border px-3 py-1.5 text-xs transition-colors",
                        accepted
                          ? "border-accent bg-accent-soft font-medium text-accent"
                          : "border-line text-muted hover:bg-paper hover:text-ink",
                      )}
                    >
                      {accepted
                        ? he.import.conversation.changeProposalApplied
                        : he.import.conversation.changeProposalApply}
                    </button>
                  ) : (
                    <span className="chip bg-paper text-muted">
                      {accepted
                        ? he.import.conversation.changeProposalApplied
                        : he.import.conversation.changeProposalIgnored}
                    </span>
                  )}
                </div>
                {proposal.userRequestExcerpt || proposal.assistantResponseExcerpt ? (
                  <details className="text-xs text-muted">
                    <summary className="cursor-pointer">{he.import.conversation.changeProposalSource}</summary>
                    {proposal.userRequestExcerpt ? (
                      <p className="mt-1 whitespace-pre-line">{proposal.userRequestExcerpt}</p>
                    ) : null}
                    {proposal.assistantResponseExcerpt ? (
                      <p className="mt-1 whitespace-pre-line">{proposal.assistantResponseExcerpt}</p>
                    ) : null}
                  </details>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}

      <div>
        <button
          type="button"
          className="btn-secondary"
          aria-expanded={previewOpen}
          onClick={() => setPreviewOpen((open) => !open)}
        >
          {previewOpen
            ? he.import.conversation.previewHide
            : he.import.conversation.previewToggle}
        </button>
      </div>

      {previewOpen ? (
        <section className="flex flex-col gap-4 rounded-xl border border-line bg-paper/40 p-4">
          <div>
            <h3 className="section-title">{he.import.conversation.ingredientsLabel}</h3>
            {previewValues.ingredients.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-1 text-sm text-ink">
                {previewValues.ingredients.map((ingredient, index) => (
                  <li key={`${ingredient.name}-${index}`} className="flex flex-wrap gap-2">
                    <span className="font-medium">{ingredient.name}</span>
                    {amountText(ingredient) ? <span className="text-muted">{amountText(ingredient)}</span> : null}
                    {ingredient.notes ? <span className="text-xs text-muted">{ingredient.notes}</span> : null}
                    {ingredient.isOptional ? (
                      <span className="chip bg-paper text-muted">אופציונלי</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">{he.import.conversation.noIngredients}</p>
            )}
          </div>
          <div>
            <h3 className="section-title">{he.import.conversation.stepsLabel}</h3>
            {previewValues.steps.length > 0 ? (
              <ol className="mt-2 flex list-inside list-decimal flex-col gap-2 text-sm leading-relaxed text-ink">
                {previewValues.steps.map((step, index) => (
                  <li key={`${step.text}-${index}`}>{step.text}</li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-muted">{he.import.conversation.noSteps}</p>
            )}
          </div>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {isPending ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={saving || discarding}
            onClick={() => void save()}
          >
            {saving ? he.import.conversation.saving : he.import.conversation.saveCurrentVersion}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={saving || discarding}
            onClick={() => void discard()}
          >
            {discarding ? he.import.conversation.discarding : he.import.conversation.discard}
          </button>
        </div>
      ) : candidate.status === "SAVED" && candidate.recipeId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/recipes/${candidate.recipeId}/edit`} className="btn-primary">
            {he.import.conversation.editRecipe}
          </Link>
          <Link href={`/recipes/${candidate.recipeId}`} className="btn-secondary">
            {he.import.conversation.openRecipe}
          </Link>
        </div>
      ) : null}
        </div>
      ) : null}
    </article>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn(
        "mt-1 size-5 shrink-0 text-muted transition-transform",
        open ? "rotate-180" : "rotate-0",
      )}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function ConversationReview({
  conversationImport,
}: {
  conversationImport: ConversationImportDto;
}) {
  const pending = conversationImport.candidates.filter((candidate) => candidate.status === "PENDING");
  const handled = conversationImport.candidates.filter((candidate) => candidate.status !== "PENDING");
  // With several recipes, open only the first one so the rest are easy to scan and expand.
  const firstOpenId = (pending[0] ?? handled[0])?.id ?? null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{he.import.conversation.selectionHint}</p>
      {conversationImport.candidates.length > 1 ? (
        <p className="rounded-xl border border-line bg-paper px-3 py-2 text-xs leading-relaxed text-muted">
          {he.import.conversation.multiHint(conversationImport.candidates.length)}
        </p>
      ) : null}
      {pending.map((candidate) => (
        <CandidateCard
          key={candidate.id}
          importId={conversationImport.id}
          candidate={candidate}
          defaultOpen={candidate.id === firstOpenId}
          totalCandidates={conversationImport.candidates.length}
        />
      ))}
      {handled.length > 0 ? (
        <div className="flex flex-col gap-3">
          {handled.map((candidate) => (
            <CandidateCard
              key={candidate.id}
              importId={conversationImport.id}
              candidate={candidate}
              defaultOpen={candidate.id === firstOpenId}
              totalCandidates={conversationImport.candidates.length}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
