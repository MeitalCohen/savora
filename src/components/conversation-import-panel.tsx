"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { he } from "@/lib/i18n/he";
import { startConversationImportAction } from "@/server/import/conversation/actions";

export function ConversationImportPanel() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [useAi, setUseAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await startConversationImportAction({ input, useAi });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.push(`/import/conversation/${result.importId}`);
    } catch {
      setError(he.import.conversation.startFailed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card flex flex-col gap-4 p-5">
      <div>
        <h2 className="section-title">{he.import.conversation.title}</h2>
        <p className="hint">{he.import.conversation.singleSubtitle}</p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <label className="label" htmlFor="conversation-input">
            {he.import.conversation.singleLabel}
          </label>
          <textarea
            id="conversation-input"
            className="field min-h-48"
            placeholder={he.import.conversation.singlePlaceholder}
            required
            maxLength={200_000}
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <p className="hint">{he.import.conversation.singleHint}</p>
        </div>

        <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-line bg-paper/50 px-3 py-2.5">
          <input
            type="checkbox"
            id="conversation-use-ai"
            className="mt-0.5 size-5 shrink-0 accent-accent"
            checked={useAi}
            onChange={(event) => setUseAi(event.target.checked)}
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-ink">
              {he.import.conversation.useAiLabel}
            </span>
            <span className="text-xs leading-relaxed text-muted">
              {he.import.conversation.useAiHint}
            </span>
          </span>
        </label>

        {error ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? he.import.conversation.submitting : he.import.conversation.submit}
          </button>
        </div>
      </form>
    </section>
  );
}
