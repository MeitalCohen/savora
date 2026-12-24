"use client";

import { useEffect, useRef } from "react";

import { useRouter } from "next/navigation";

import type { ImportStage } from "@/generated/prisma/enums";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

/** Stages shown as a checklist; MERGE/NOTIFY arrive later. */
const VISIBLE_STAGES: ImportStage[] = [
  "VALIDATE_URL",
  "FETCH_SOURCE",
  "EXTRACT",
  "FETCH_COMMENTS",
  "DISCOVER_LINKS",
  "SAVE_DRAFT",
  "DONE",
];

const POLL_INTERVAL_MS = 1_500;
const POLL_TIMEOUT_MS = 120_000;

export function ImportProgress({ stage }: { stage: ImportStage }) {
  const router = useRouter();
  const startedAt = useRef(0);

  useEffect(() => {
    // Set inside the effect: reading the clock during render is impure.
    startedAt.current = Date.now();

    const timer = setInterval(() => {
      if (Date.now() - startedAt.current > POLL_TIMEOUT_MS) {
        clearInterval(timer);
        return;
      }
      router.refresh();
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [router]);

  return (
    <section className="card flex flex-col gap-4 p-5" aria-live="polite">
      <div>
        <h2 className="section-title">{he.import.progressTitle}</h2>
        <p className="hint">{he.import.progressBody}</p>
      </div>

      <ImportStageList stage={stage} />
    </section>
  );
}

/** The stage checklist on its own, for import flows that poll on their own schedule. */
export function ImportStageList({ stage }: { stage: ImportStage }) {
  const currentIndex = VISIBLE_STAGES.indexOf(stage);

  return (
    <ol className="flex flex-col gap-2">
      {VISIBLE_STAGES.map((visibleStage, index) => {
        const done = currentIndex > index || stage === "DONE";
        const active = index === currentIndex;

        return (
          <li key={visibleStage} className="flex items-center gap-2 text-sm">
            <span
              aria-hidden="true"
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold",
                done
                  ? "bg-success-soft text-success"
                  : active
                    ? "bg-accent-soft text-accent"
                    : "bg-paper text-muted",
              )}
            >
              {done ? "✓" : index + 1}
            </span>
            <span className={cn(active ? "font-medium text-ink" : "text-muted")}>
              {he.import.stage[visibleStage]}
            </span>
            {active ? (
              <span className="ms-auto animate-pulse text-xs text-accent">…</span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
