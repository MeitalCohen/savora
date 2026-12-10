import type { CookingOutcome } from "@/generated/prisma/enums";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

const STYLES: Record<CookingOutcome, string> = {
  SUCCESSFUL: "bg-success-soft text-success",
  UNSUCCESSFUL: "bg-danger-soft text-danger",
  MIXED: "bg-warning-soft text-warning",
  NOT_RATED: "bg-paper text-muted",
};

export function OutcomeChip({
  outcome,
  className,
}: {
  outcome: CookingOutcome | null;
  className?: string;
}) {
  if (outcome === null) {
    return <span className={cn("chip bg-paper text-muted", className)}>{he.card.neverCooked}</span>;
  }

  return <span className={cn("chip", STYLES[outcome], className)}>{he.outcome[outcome]}</span>;
}

export function RatingStars({ rating }: { rating: number | null }) {
  if (rating === null) return null;
  const stars = "★".repeat(rating) + "☆".repeat(Math.max(0, 5 - rating));
  return (
    <span className="text-sm text-warning" aria-label={`${he.cooked.rating}: ${rating}/5`}>
      {stars}
    </span>
  );
}
