export type Theme = "light" | "dark";

/**
 * Where the user's choice is kept. public/index.html reads the same key to apply the theme before React starts, so
 * change both together.
 */
export const themeStorageKey = "theme";

const darkQuery = "(prefers-color-scheme: dark)";

/** The browser chrome colour on mobile, matching --color-bg in each theme. */
const themeColors: Record<Theme, string> = { light: "#ffffff", dark: "#0e0f11" };

/** The theme the user chose here, if any. */
export const getStoredTheme = (): Theme | null => {
	try {
		const stored = window.localStorage.getItem(themeStorageKey);
		return stored === "light" || stored === "dark" ? stored : null;
	} catch {
		// Storage can be blocked (private modes, strict cookie settings).
		return null;
	}
};

export const storeTheme = (theme: Theme) => {
	try {
		window.localStorage.setItem(themeStorageKey, theme);
	} catch {
		// Not remembered, but still applied for this visit.
	}
};

/** The operating system's preference (light where the browser can't tell, as in tests). */
export const getSystemTheme = (): Theme => (window.matchMedia?.(darkQuery).matches ? "dark" : "light");

/** Calls back when the operating system's preference changes; returns a function that stops listening. */
export const watchSystemTheme = (onChange: (theme: Theme) => void): (() => void) => {
	const query = window.matchMedia?.(darkQuery);
	if (!query) {
		return () => {};
	}
	const listener = (event: MediaQueryListEvent) => onChange(event.matches ? "dark" : "light");
	query.addEventListener("change", listener);
	return () => query.removeEventListener("change", listener);
};

export const applyTheme = (theme: Theme) => {
	document.documentElement.dataset.theme = theme;
	document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColors[theme]);
};
