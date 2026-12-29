import { cache } from "react";

import { countOpenShoppingListItems } from "@/server/shopping-list/service";

const getOpenShoppingCount = cache(countOpenShoppingListItems);

/**
 * Async badge for the header's shopping-list link. It renders inside a Suspense boundary so
 * the rest of the page shell never waits on this count query, and the header's desktop/mobile
 * copies share one memoized lookup.
 */
export async function ShoppingBadge({ ownerId }: { ownerId: string }) {
  const count = await getOpenShoppingCount(ownerId);
  if (count === 0) return null;

  return (
    <span className="chip bg-accent-soft px-2 text-xs tabular-nums text-accent">
      {count}
    </span>
  );
}
