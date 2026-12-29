/**
 * Cookie contract for the collapsible search/filter panels.
 *
 * The server pages read these cookies so a minimized panel renders minimized on the first
 * paint (no flash), and the offline shell — which is prerendered without request cookies —
 * syncs the same cookie from the client after hydration.
 */
export const SEARCH_PANEL_COOKIE_PREFIX = "savora.search-panel.";

export type SearchPanelId =
  | "library"
  | "offline-library"
  | "admin-activity"
  | "admin-requests";

export function searchPanelCookieName(id: SearchPanelId): string {
  return `${SEARCH_PANEL_COOKIE_PREFIX}${id}`;
}

/** Only an explicit "collapsed" cookie minimizes the panel; anything else keeps it open. */
export function isSearchPanelCollapsed(value: string | undefined): boolean {
  return value === "collapsed";
}
