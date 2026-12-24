"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

import type { ConversationImportStage } from "@/generated/prisma/enums";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

const STAGES: ConversationImportStage[] = [
  "READ_SOURCE",
  "SEGMENT_RECIPES",
  "EXTRACT_LOCAL",
  "EXTRACT_AI",
  "BUILD_CANDIDATES",
  "DONE",
];

const POLL_INTERVAL_MS = 1_500;
const POLL_TIMEOUT_MS = 120_000;

export function ConversationProgress({ stage }: { stage: ConversationImportStage }) {
  const router = useRouter();
  const startedAt = useRef(0);

  useEffect(() => {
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

  const currentIndex = STAGES.indexOf(stage);

  return (
    <section className="card flex flex-col gap-4 p-5" aria-live="polite">
      <div>
        <h2 className="section-title">{he.import.conversation.progressTitle}</h2>
        <p className="hint">{he.import.conversation.progressBody}</p>
      </div>
      <ol className="flex flex-col gap-2">
        {STAGES.map((visibleStage, index) => {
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
                {he.import.conversation.stages[visibleStage]}
              </span>
              {active ? <span className="ms-auto animate-pulse text-xs text-accent">…</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
