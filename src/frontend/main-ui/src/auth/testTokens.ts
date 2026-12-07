/** For tests: an unsigned JWT that expires `secondsFromNow` from now. The browser never checks signatures. */
export const makeToken = (secondsFromNow: number, now = Date.now()) => {
	const payload = btoa(JSON.stringify({ id: "user-1", exp: Math.floor(now / 1000) + secondsFromNow }))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
	return `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${payload}.signature`;
};
