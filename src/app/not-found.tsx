/* eslint-disable @next/next/no-html-link-for-pages -- deliberately a full-page link back to the
   library (reachable from external recipe links whose session redirect failed). */
import { he } from "@/lib/i18n/he";

export default function NotFound() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="card flex max-w-md flex-col items-center gap-3 p-8 text-center">
        <h1 className="text-xl font-semibold text-ink">{he.errors.notFoundTitle}</h1>
        <p className="text-sm text-muted">{he.errors.notFoundBody}</p>
        {/* Full navigation: this page can be reached from an external recipe link whose session
            redirect failed; a hard link always lands on the library. */}
        <a href="/" className="btn-primary mt-2">
          {he.recipe.backToLibrary}
        </a>
      </div>
    </div>
  );
}
