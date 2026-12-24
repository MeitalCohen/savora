import { he } from "@/lib/i18n/he";

/**
 * Route-level loading UI for the signed-in area.
 *
 * Every page here is dynamic (it reads the session), so without a loading boundary a tap on a
 * link blocks with no visual feedback until the server responds — which on a phone over a
 * tunnel feels like the navigation "did nothing". This renders immediately while the next route
 * streams in.
 */
export default function AppLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="size-5 shrink-0 animate-spin rounded-full border-2 border-line border-t-accent"
        />
        <span className="text-sm text-muted">{he.common.loading}</span>
      </div>

      <div className="flex flex-col gap-2">
        <div className="h-7 w-44 animate-pulse rounded-lg bg-line/60" />
        <div className="h-4 w-24 animate-pulse rounded bg-line/50" />
      </div>

      <div className="h-24 animate-pulse rounded-2xl border border-line bg-surface" />

      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="h-32 animate-pulse rounded-2xl border border-line bg-surface"
          />
        ))}
      </div>
    </div>
  );
}
