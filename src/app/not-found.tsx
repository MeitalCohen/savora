import Link from "next/link";

import { he } from "@/lib/i18n/he";

export default function NotFound() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="card flex max-w-md flex-col items-center gap-3 p-8 text-center">
        <h1 className="text-xl font-semibold text-ink">{he.errors.notFoundTitle}</h1>
        <p className="text-sm text-muted">{he.errors.notFoundBody}</p>
        <Link href="/" className="btn-primary mt-2">
          {he.recipe.backToLibrary}
        </Link>
      </div>
    </div>
  );
}
