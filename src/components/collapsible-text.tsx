"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";
import { he } from "@/lib/i18n/he";

/**
 * Long report / error text with an inline "show more" toggle. Short text renders as-is, so the
 * occasional collapse control never appears where it is not needed.
 */
export function CollapsibleText({
  text,
  limit = 400,
  className,
}: {
  text: string;
  limit?: number;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > limit;
  const shown = !isLong || expanded ? text : `${text.slice(0, limit).trimEnd()}…`;

  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
        {shown}
      </p>
      {isLong ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="text-xs font-medium text-accent underline-offset-2 hover:underline"
        >
          {expanded ? he.common.showLess : he.common.showMore}
        </button>
      ) : null}
    </div>
  );
}
