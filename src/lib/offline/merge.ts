import type { OfflineSnapshot, OfflineSnapshotDelta } from "./types";

/**
 * Applies a server sync response to the device copy:
 * - a full response replaces the copy completely,
 * - an incremental response drops `removedRecipeIds` (deleted, trashed, archived or no longer
 *   shared), replaces recipes whose `version` changed, adds new ones, and keeps untouched local
 *   recipes along with their stored version.
 */
export function mergeOfflineSnapshot(
  existing: OfflineSnapshot | null,
  delta: OfflineSnapshotDelta,
): OfflineSnapshot {
  const base =
    !delta.full && existing && existing.version === delta.version && existing.user.id === delta.user.id
      ? existing
      : null;

  const byId = new Map(base?.recipes.map((recipe) => [recipe.id, recipe]) ?? []);
  for (const id of delta.removedRecipeIds) byId.delete(id);
  for (const recipe of delta.recipes) byId.set(recipe.id, recipe);

  return {
    version: delta.version,
    generatedAt: delta.generatedAt,
    user: delta.user,
    categories: delta.categories,
    recipes: [...byId.values()],
  };
}
