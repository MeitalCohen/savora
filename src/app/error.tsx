"use client";

import { he } from "@/lib/i18n/he";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="card flex max-w-md flex-col items-center gap-3 p-8 text-center">
        <h1 className="text-xl font-semibold text-ink">{he.errors.genericTitle}</h1>
        <p className="text-sm text-muted">{he.errors.genericBody}</p>
        <button type="button" className="btn-primary mt-2" onClick={reset}>
          {he.errors.retry}
        </button>
      </div>
    </div>
  );
}
