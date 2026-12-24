/** Page-size options for the main recipe library screen. */
export const LIBRARY_DEFAULT_PAGE_SIZE = 24;
export const LIBRARY_PAGE_SIZES = [12, 24, 42, 60] as const;
export type LibraryPageSize = (typeof LIBRARY_PAGE_SIZES)[number];

/** Remembers the user's preferred page size between visits. */
export const LIBRARY_PAGE_SIZE_COOKIE = "savora-library-page-size";

export function isLibraryPageSize(value: number): value is LibraryPageSize {
  return (LIBRARY_PAGE_SIZES as readonly number[]).includes(value);
}
