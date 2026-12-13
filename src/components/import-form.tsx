"use client";

import { useActionState } from "react";

import { he } from "@/lib/i18n/he";
import { submitImportAction, type ImportFormState } from "@/server/import/actions";

const initialState: ImportFormState = null;

export function ImportForm() {
  const [state, formAction, pending] = useActionState(submitImportAction, initialState);

  return (
    <form action={formAction} className="card flex flex-col gap-4 p-5">
      <div>
        <label className="label" htmlFor="url">
          {he.import.urlLabel}
        </label>
        <input
          id="url"
          name="url"
          type="url"
          dir="ltr"
          className="field text-start"
          placeholder={he.import.urlPlaceholder}
          required
          autoFocus
          maxLength={2048}
        />
        <p className="hint">{he.import.hint}</p>
      </div>

      {state?.message ? (
        <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.message}
        </p>
      ) : null}

      <div>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? he.import.submitting : he.import.submit}
        </button>
      </div>
    </form>
  );
}
