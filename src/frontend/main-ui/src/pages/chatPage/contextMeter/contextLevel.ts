import { ContextUsage } from "../../../types/chat";

/** The chat starts warning once it has gone this share of the way to the point it is compressed at. */
const WARN_SHARE_OF_COMPRESS_AT = 0.75;

/**
 * - `ok`: plenty of room.
 * - `filling`: getting close to the point where the earlier messages are summarised.
 * - `full`: past it, so the next message summarises them first.
 */
type ContextLevel = "ok" | "filling" | "full";

const contextLevel = ({ tokens, contextWindow, compressAt }: ContextUsage): ContextLevel => {
	const share = tokens / contextWindow;
	if (share >= compressAt) {
		return "full";
	}
	return share >= compressAt * WARN_SHARE_OF_COMPRESS_AT ? "filling" : "ok";
};

/** A share (0 to 1) as a whole percentage, at most 100. */
const toPercent = (share: number) => Math.min(100, Math.round(share * 100));

export { contextLevel, toPercent, type ContextLevel };
