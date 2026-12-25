const STORAGE_KEY = "color-scheme";
const COLOR_SCHEME_META = 'meta[name="color-scheme"]';
const THEME_TOGGLE = "[data-theme-toggle]";
const THEME_COLOR_META = "meta[data-theme-color]";
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

type ColorScheme = "light" | "dark";

declare global {
  interface Window {
    __blogThemeInitialized?: boolean;
  }
}

const isColorScheme = (value: string | null): value is ColorScheme =>
  value === "light" || value === "dark";

const getStoredScheme = (): ColorScheme | null => {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isColorScheme(value) ? value : null;
  } catch {
    return null;
  }
};

const setStoredScheme = (scheme: ColorScheme | null) => {
  try {
    if (scheme === null) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, scheme);
    }
  } catch {
    // Storage can be unavailable; the in-page override still applies.
  }
};

const getSystemScheme = (): ColorScheme =>
  darkQuery.matches ? "dark" : "light";

const applyColorScheme = (stored: ColorScheme | null) => {
  const meta = document.querySelector<HTMLMetaElement>(COLOR_SCHEME_META);
  if (meta) meta.content = stored ?? "light dark";

  const isDark = (stored ?? getSystemScheme()) === "dark";

  for (const toggle of document.querySelectorAll<HTMLElement>(THEME_TOGGLE)) {
    toggle.setAttribute("aria-checked", String(isDark));
  }

  for (const themeColor of document.querySelectorAll<HTMLMetaElement>(
    THEME_COLOR_META,
  )) {
    themeColor.media =
      themeColor.dataset.themeColor === (isDark ? "dark" : "light")
        ? "all"
        : "not all";
  }
};

const syncWithStoredScheme = () => {
  applyColorScheme(getStoredScheme());
};

const toggleScheme = () => {
  const current = getStoredScheme() ?? getSystemScheme();
  const target: ColorScheme = current === "dark" ? "light" : "dark";
  const stored = target === getSystemScheme() ? null : target;

  setStoredScheme(stored);
  applyColorScheme(stored);
};

const initializeTheme = () => {
  syncWithStoredScheme();

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (!target.closest(THEME_TOGGLE)) return;
    toggleScheme();
  });

  darkQuery.addEventListener("change", () => {
    if (getStoredScheme() === null) syncWithStoredScheme();
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    syncWithStoredScheme();
  });

  document.addEventListener("astro:after-swap", syncWithStoredScheme);
};

if (!window.__blogThemeInitialized) {
  window.__blogThemeInitialized = true;
  initializeTheme();
}

export {};
