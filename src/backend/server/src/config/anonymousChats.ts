const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

/**
 * How long an anonymous session's chats are kept after they were last used. Set `ANONYMOUS_CHAT_TTL_SECONDS` to
 * change it; defaults to a day.
 */
export const getAnonymousChatTtlSeconds = (): number => {
	const configured = Number.parseInt(process.env.ANONYMOUS_CHAT_TTL_SECONDS ?? "", 10);
	return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_TTL_SECONDS;
};
