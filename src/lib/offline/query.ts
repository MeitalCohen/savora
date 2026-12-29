import {
  ALL_CATEGORIES_FILTER,
  descendantCategoryIds,
  UNCATEGORIZED_FILTER,
} from "@/lib/categories";

import type { OfflineRecipe, OfflineSnapshot } from "./types";

export type OfflineLibraryQuery = {
  q: string;
  category: string;
  favorites: boolean;
};

export type OfflineView =
  | { kind: "library"; query: OfflineLibraryQuery }
  | { kind: "recipe"; id: string }
  | { kind: "folders" };

export function emptyOfflineQuery(): OfflineLibraryQuery {
  return { q: "", category: ALL_CATEGORIES_FILTER, favorites: false };
}

/** Only same-origin absolute paths are accepted as offline targets. */
export function normalizeOfflinePath(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (value === "" || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export function parseOfflineView(pathWithQuery: string): OfflineView {
  let url: URL;
  try {
    url = new URL(pathWithQuery, "http://savora.offline");
  } catch {
    return { kind: "library", query: emptyOfflineQuery() };
  }

  const segments = url.pathname.split("/").filter(Boolean);
  if (segments[0] === "recipes" && segments[1]) {
    let id: string;
    try {
      id = decodeURIComponent(segments[1]);
    } catch {
      id = segments[1];
    }
    return { kind: "recipe", id };
  }
  if (segments[0] === "folders") return { kind: "folders" };

  return { kind: "library", query: parseOfflineQuery(url.searchParams) };
}

export function parseOfflineQuery(params: URLSearchParams): OfflineLibraryQuery {
  return {
    q: (params.get("q") ?? "").trim().slice(0, 200),
    category: params.get("category")?.trim() || ALL_CATEGORIES_FILTER,
    favorites: params.get("favorites") === "1",
  };
}

/** Path used for internal offline navigation; mirrors the online library's query format. */
export function buildOfflineLibraryPath(query: OfflineLibraryQuery): string {
  const params = new URLSearchParams();
  const search = query.q.trim();
  if (search !== "") params.set("q", search);
  if (query.category !== ALL_CATEGORIES_FILTER) params.set("category", query.category);
  if (query.favorites) params.set("favorites", "1");
  const serialized = params.toString();
  return serialized ? `/?${serialized}` : "/";
}

function normalizeForSearch(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Same semantics as the online library filters: search matches title, ingredient names and
 * folder names; folder selection includes nested folders; favorites are owner-scoped.
 */
export function filterOfflineRecipes(
  snapshot: OfflineSnapshot,
  query: OfflineLibraryQuery,
): OfflineRecipe[] {
  const search = normalizeForSearch(query.q);
  const subtree =
    query.category !== ALL_CATEGORIES_FILTER &&
    query.category !== UNCATEGORIZED_FILTER
      ? descendantCategoryIds(snapshot.categories, query.category)
      : null;

  return snapshot.recipes
    .filter((recipe) => {
      if (query.favorites) {
        if (recipe.ownerId !== snapshot.user.id || !recipe.isFavorite) return false;
      }

      if (query.category === UNCATEGORIZED_FILTER) {
        if (recipe.category !== null) return false;
      } else if (subtree) {
        if (recipe.category === null || !subtree.has(recipe.category.id)) return false;
      }

      if (search !== "") {
        const haystack = [
          recipe.title,
          recipe.category?.name ?? "",
          ...recipe.ingredients.map((ingredient) => ingredient.name),
        ].map(normalizeForSearch);
        if (!haystack.some((value) => value.includes(search))) return false;
      }

      return true;
    })
    .sort(compareNewestFirst);
}

function compareNewestFirst(a: OfflineRecipe, b: OfflineRecipe): number {
  const byCreated = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (byCreated !== 0) return byCreated;
  return b.id.localeCompare(a.id);
}

/** Library recipes in a folder or any of its subfolders (matches the folder view). */
export function countOfflineFolderRecipes(
  snapshot: OfflineSnapshot,
  categoryId: string,
): number {
  const ids = descendantCategoryIds(snapshot.categories, categoryId);
  return snapshot.recipes.filter(
    (recipe) => recipe.category !== null && ids.has(recipe.category.id),
  ).length;
}
