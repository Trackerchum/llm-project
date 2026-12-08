/**
 * Stroke icons drawn on a 24×24 grid, as SVG path data. Shapes in `filled` are filled instead of stroked.
 * Add an icon here, then use it as <Icon name="..." />.
 */
export const icons = {
	alert: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"],
	check: ["M20 6 9 17l-5-5"],
	checkCircle: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z", "m8 12 3 3 5-6"],
	chevronDown: ["m6 9 6 6 6-6"],
	chat: ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"],
	clock: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z", "M12 6v6l4 2"],
	close: ["M18 6 6 18", "m6 6 12 12"],
	globe: [
		"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z",
		"M2 12h20",
		"M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10z",
	],
	image: [
		"M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
		"M10.5 8.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
		"m21 15-5-5L5 21",
	],
	info: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z", "M12 16v-4", "M12 8h.01"],
	layers: ["m12 2 10 5-10 5L2 7z", "m2 17 10 5 10-5", "m2 12 10 5 10-5"],
	logOut: ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
	moon: ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"],
	panel: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M9 3v18"],
	plus: ["M12 5v14", "M5 12h14"],
	send: ["M12 19V5", "m5 12 7-7 7 7"],
	sparkle: ["M12 3 13.9 8.1 19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z", "M19 15v4", "M17 17h4"],
	stop: ["M7 7h10v10H7z"],
	sun: [
		"M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
		"M12 2v2",
		"M12 20v2",
		"m4.9 4.9 1.4 1.4",
		"m17.7 17.7 1.4 1.4",
		"M2 12h2",
		"M20 12h2",
		"m6.3 17.7-1.4 1.4",
		"m19.1 4.9-1.4 1.4",
	],
	trash: ["M3 6h18", "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2", "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"],
	user: ["M20 21a8 8 0 0 0-16 0", "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z"],
	zap: ["M13 2 3 14h9l-1 8 10-12h-9z"],
};

export const filled: ReadonlySet<IconName> = new Set<IconName>(["stop"]);

export type IconName = keyof typeof icons;
