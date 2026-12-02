/** Returned (with a non-2xx HTTP status) by every agent endpoint on failure. */
type AgentErrorResponse = {
	ok: false;
	error: string;
	details?: unknown;
};

export { type AgentErrorResponse };
