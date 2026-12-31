import type { CategorySelectOption } from "@/server/categories/service";
import type { RecipeDetailDto } from "@/server/recipes/service";

/** Bump when the snapshot shape changes so older device copies are rejected and refetched. */
export const OFFLINE_SNAPSHOT_VERSION = 3;

/**
 * A recipe as it is stored on the device. `updatedAt` (inherited from the DTO) is the recipe's
 * last-modified date in the app; `version` is a server-computed revision of the whole payload
 * that changes whenever any part of it changes (fields, ingredients, steps, sources, attempts,
 * favorite state, folder name, ...). Both are kept per recipe so sync can compare them.
 */
export type OfflineRecipe = RecipeDetailDto & { version: string };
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

/**
 * Sync response. In incremental mode (`full: false`), `recipes` contains only recipes that are
 * new on the device or whose `version` differs from the version the device reported, and
 * `removedRecipeIds` lists recipes that are no longer part of the live library (deleted, trashed,
 * archived, or no longer shared). In full mode (`full: true`, e.g. first sync or a schema bump)
 * `recipes` is the complete live library and `removedRecipeIds` is empty.
 */
export type OfflineSnapshotDelta = {
  version: typeof OFFLINE_SNAPSHOT_VERSION;
  generatedAt: string;
  user: { id: string; displayName: string; username: string };
  full: boolean;
  recipes: OfflineRecipe[];
  removedRecipeIds: string[];
  categories: OfflineCategory[];
};

/** Recipe id -> version, as currently stored on the device. */
export type OfflineKnownVersions = Record<string, string>;
