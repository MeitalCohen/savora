/**
 * Light/dark theme helpers shared by the header menu and the profile settings.
 *
 * The `dark` class on <html> is the single source of truth at runtime: it is set before paint by
 * the root layout script, so the UI never needs React state to stay in sync with the chosen mode.
 */
export type ThemeMode = "light" | "dark";

export const THEME_STORAGE_KEY = "savora-theme";

export const THEME_COLORS: Record<ThemeMode, string> = {
  light: "#f6efe3",
  dark: "#39352f",
};

export function applyTheme(mode: ThemeMode) {
  const dark = mode === "dark";
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLORS[mode]);

  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Storage can be unavailable (private mode); the choice still applies to this page.
  }
}

export function toggleTheme() {
  const dark = document.documentElement.classList.contains("dark");
  applyTheme(dark ? "light" : "dark");
}
