import { OFFLINE_SNAPSHOT_VERSION, type OfflineSnapshot } from "@/lib/offline/types";
import { listCategoryOptions } from "@/server/categories/service";
import { listRecipesForOffline } from "@/server/recipes/service";

/**
 * Builds the device-local offline copy for a signed-in user. The snapshot contains the same
 * live recipes the library lists (own recipes plus shared-folder recipes) and the folder options
 * needed to browse them without a network connection.
 */
export async function buildOfflineSnapshot(user: {
  id: string;
  displayName: string;
  username: string;
}): Promise<OfflineSnapshot> {
  const [recipes, categories] = await Promise.all([
    listRecipesForOffline(user.id),
    listCategoryOptions(user.id),
  ]);

  return {
    version: OFFLINE_SNAPSHOT_VERSION,
    generatedAt: new Date().toISOString(),
    user: { id: user.id, displayName: user.displayName, username: user.username },
    recipes,
    categories,
  };
}
