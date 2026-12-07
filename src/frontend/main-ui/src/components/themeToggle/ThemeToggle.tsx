import { useEffect, useState } from "react";
import Icon from "../icon";
import { applyTheme, getStoredTheme, getSystemTheme, storeTheme, Theme, watchSystemTheme } from "../../helpers/theme";
import "./ThemeToggle.scss";

/** Switches between the light and dark themes. Until the user picks one, the theme follows the operating system. */
const ThemeToggle = () => {
	const [theme, setTheme] = useState<Theme>(() => getStoredTheme() ?? getSystemTheme());
	const [hasChosen, setHasChosen] = useState(() => getStoredTheme() !== null);

	useEffect(() => {
		applyTheme(theme);
	}, [theme]);

	useEffect(() => (hasChosen ? undefined : watchSystemTheme(setTheme)), [hasChosen]);

	const isDark = theme === "dark";

	return (
		<button
			type="button"
			className="themeToggle"
			aria-label="Dark mode"
			aria-pressed={isDark}
			title={isDark ? "Switch to light mode" : "Switch to dark mode"}
			onClick={() => {
				const next: Theme = isDark ? "light" : "dark";
				storeTheme(next);
				setHasChosen(true);
				setTheme(next);
			}}
		>
			<Icon name={isDark ? "sun" : "moon"} />
		</button>
	);
};

export default ThemeToggle;
