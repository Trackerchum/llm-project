import { useCallback, useSyncExternalStore } from "react";

/** Whether a CSS media query matches, kept up to date. False where the browser can't tell (as in tests). */
const useMediaQuery = (query: string): boolean => {
	const subscribe = useCallback(
		(onChange: () => void) => {
			const list = window.matchMedia?.(query);
			list?.addEventListener("change", onChange);
			return () => list?.removeEventListener("change", onChange);
		},
		[query],
	);

	return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false);
};

export default useMediaQuery;
