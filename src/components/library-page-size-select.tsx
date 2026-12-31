"use client";

import { he } from "@/lib/i18n/he";
import { LIBRARY_PAGE_SIZES, LIBRARY_PAGE_SIZE_COOKIE } from "@/lib/library-pagination";

/**
 * Page-size picker for the library filters. Changing it remembers the choice in a cookie; the
 * filter dialog's Apply button (or the next search/sort submit) sends the value in the form.
 */
export function LibraryPageSizeSelect({ value }: { value: number }) {
  return (
    <div>
      <label className="label" htmlFor="pageSize">
        {he.library.pageSizeLabel}
      </label>
      <select
        id="pageSize"
        name="pageSize"
        className="field"
        defaultValue={String(value)}
        onChange={(event) => {
          document.cookie = `${LIBRARY_PAGE_SIZE_COOKIE}=${event.currentTarget.value}; path=/; max-age=31536000; samesite=lax`;
        }}
      >
        {LIBRARY_PAGE_SIZES.map((size) => (
          <option key={size} value={String(size)}>
            {size}
          </option>
        ))}
      </select>
    </div>
  );
}
