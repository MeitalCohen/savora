import type { CategorySelectOption } from "@/server/categories/service";
import type { RecipeDetailDto } from "@/server/recipes/service";

/** Bump when the snapshot shape changes so older device copies are rejected and refetched. */
export const OFFLINE_SNAPSHOT_VERSION = 1;

export type OfflineRecipe = RecipeDetailDto;
export type OfflineCategory = CategorySelectOption;

/**
 * A complete, serializable copy of everything the library shows to one user. Stored in the
 * browser's IndexedDB; never persisted on the server.
 */
export type OfflineSnapshot = {
  version: typeof OFFLINE_SNAPSHOT_VERSION;
  generatedAt: string;
  user: { id: string; displayName: string; username: string };
  recipes: OfflineRecipe[];
  categories: OfflineCategory[];
};
