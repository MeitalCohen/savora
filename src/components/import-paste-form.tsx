"use client";

import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import { submitPastedTextAction, type PasteFormState } from "@/server/import/actions";

const initialState: PasteFormState = null;

/**
 * Paste a recipe that lives in a Facebook comment (or a nested reply) — the compliant fallback,
 * because comment bodies are not readable without an authorized API.
 */
export function ImportPasteForm() {
  const [state, formAction, pending] = useActionState(submitPastedTextAction, initialState);

  return (
    <form action={formAction} className="card flex flex-col gap-4 p-5">
      <div>
        <h2 className="section-title">{he.import.pasteSectionTitle}</h2>
        <p className="hint">{he.import.pasteSectionHint}</p>
      </div>

      <div>
        <label className="label" htmlFor="pasteText">
          {he.import.pasteTextLabel}
        </label>
        <textarea
          id="pasteText"
          name="text"
          className="field min-h-40"
          placeholder={he.import.pasteTextPlaceholder}
          required
          maxLength={20_000}
        />
      </div>

      <div>
        <label className="label" htmlFor="pasteUrl">
          {he.import.pasteUrlLabel}
        </label>
        <input
          id="pasteUrl"
          name="sourceUrl"
          type="url"
          dir="ltr"
          className="field text-start"
          placeholder={he.import.urlPlaceholder}
          maxLength={2048}
        />
        <p className="hint">{he.import.pasteUrlHint}</p>
      </div>

      {state?.message ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.message}
        </p>
      ) : null}

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.import.pasteSubmitting : he.import.pasteSubmit}
        </button>
      </div>
    </form>
  );
}
