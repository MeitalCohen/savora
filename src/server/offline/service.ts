import { createHash } from "node:crypto";

import {
  OFFLINE_SNAPSHOT_VERSION,
  type OfflineKnownVersions,
  type OfflineRecipe,
  type OfflineSnapshotDelta,
} from "@/lib/offline/types";
import { listCategoryOptions } from "@/server/categories/service";
import { listRecipesForOffline, type RecipeDetailDto } from "@/server/recipes/service";

/**
 * Revision of one recipe's offline payload. Hashing the complete DTO means any observable change
 * (fields, ingredients, steps, sources, cooking attempts, favorite state, folder name, ...)
 * produces a new version, so the device knows exactly which recipes to refresh.
 */
export function offlineRecipeVersion(recipe: RecipeDetailDto): string {
  return createHash("sha256").update(JSON.stringify(recipe)).digest("base64url").slice(0, 22);
}

function withOfflineVersion(recipe: RecipeDetailDto): OfflineRecipe {
  return { ...recipe, version: offlineRecipeVersion(recipe) };
}

export type OfflineSyncRequest = {
  /** User id of the device copy, when there is one. */
  userId: string | null;
  /** Recipe id -> version currently stored on the device. */
  versions: OfflineKnownVersions;
  /** True when the device already has a copy it wants to update in place. */
  incremental: boolean;
};

/**
 * Builds the device-local offline copy for a signed-in user. The snapshot contains the same
 * live recipes the library lists (own recipes plus shared-folder recipes) and the folder options
 * needed to browse them without a network connection.
 *
 * With `incremental`, only new/changed recipes are returned and ids that are no longer in the
 * live library are reported in `removedRecipeIds`. Without it (or when the device copy belongs
 * to another user) the response is a full snapshot the device replaces its copy with.
 */
export async function buildOfflineSnapshot(
  user: {
    id: string;
    displayName: string;
    username: string;
  },
  request: Partial<OfflineSyncRequest> = {},
): Promise<OfflineSnapshotDelta> {
  const [recipes, categories] = await Promise.all([
    listRecipesForOffline(user.id),
    listCategoryOptions(user.id),
  ]);

  // A partial answer is only safe when it is relative to the same user's existing copy.
  const sameUser = request.userId === undefined || request.userId === user.id;
  const incremental = request.incremental === true && sameUser;
  const knownVersions: OfflineKnownVersions = incremental ? (request.versions ?? {}) : {};

  const versioned = recipes.map(withOfflineVersion);
  const liveIds = new Set(versioned.map((recipe) => recipe.id));
  const changedRecipes = incremental
    ? versioned.filter((recipe) => knownVersions[recipe.id] !== recipe.version)
    : versioned;
  const removedRecipeIds = incremental
    ? Object.keys(knownVersions).filter((id) => !liveIds.has(id))
    : [];

  return {
    version: OFFLINE_SNAPSHOT_VERSION,
    generatedAt: new Date().toISOString(),
    user: { id: user.id, displayName: user.displayName, username: user.username },
    full: !incremental,
    recipes: changedRecipes,
    removedRecipeIds,
    categories,
  };
}
