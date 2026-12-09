import { useState } from "react";
import Button from "../../../components/button";
import Icon from "../../../components/icon";
import { ContextUsage } from "../../../types/chat";
import { ContextLevel, contextLevel, toPercent } from "./contextLevel";
import "./ContextMeter.scss";

type ContextWarningProps = {
	/** Missing for a chat with no usage reported yet: nothing to warn about. */
	usage?: ContextUsage;
	onStartNewChat: () => void;
};

/**
 * Warns as the chat nears the point where its earlier messages are summarised to make room in the context window, and
 * again once it has passed it. Mount one per chat (key it by the chat's id), so a dismissed warning stays dismissed
 * for that chat only, until it moves to the next level.
 */
const ContextWarning = ({ usage, onStartNewChat }: ContextWarningProps) => {
	const [dismissedLevel, setDismissedLevel] = useState<ContextLevel | null>(null);
	const level = usage ? contextLevel(usage) : "ok";
	const show = usage && level !== "ok" && dismissedLevel !== level;

	return (
		// Always on the page, so the warning is announced when it appears.
		<div className="contextWarningRegion" role="status">
			{show && (
				<div className="contextWarning">
					<Icon name="alert" size={1} />
					<p className="contextWarning__text">
						{level === "full"
							? "This chat has filled the context window. Your next message will summarise the earlier " +
								"ones first, and the model will go on from the summary."
							: `This chat is filling the context window. At ${toPercent(usage.compressAt)}%, the ` +
								"earlier messages will be summarised to make room."}{" "}
						Start a new chat to keep everything in context.
					</p>
					<div className="contextWarning__actions">
						<Button variant="secondary" size="sm" icon="plus" onClick={onStartNewChat}>
							New chat
						</Button>
						<button
							type="button"
							className="contextWarning__dismiss"
							aria-label="Dismiss context warning"
							onClick={() => setDismissedLevel(level)}
						>
							<Icon name="close" size={1} />
						</button>
					</div>
				</div>
			)}
		</div>
	);
};

export default ContextWarning;
