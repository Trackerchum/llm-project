import { useId } from "react";
import { ContextUsage } from "../../../types/chat";
import { contextLevel, toPercent } from "./contextLevel";
import "./ContextMeter.scss";

type ContextMeterProps = {
	usage: ContextUsage;
	/** The model the next message will go to. */
	selectedModel: string;
};

/**
 * How much of the model's context window the chat fills, as of its last reply, with a mark where its earlier
 * messages are summarised to make room.
 */
const ContextMeter = ({ usage, selectedModel }: ContextMeterProps) => {
	const labelId = useId();
	const used = toPercent(usage.tokens / usage.contextWindow);
	const compressAt = toPercent(usage.compressAt);
	const details =
		`${usage.estimated ? "About " : ""}${usage.tokens.toLocaleString()} of ` +
		`${usage.contextWindow.toLocaleString()} tokens, counted by ${usage.model}. ` +
		`The earlier messages are summarised at ${compressAt}%.` +
		(usage.model === selectedModel ? "" : " Other models count and fit tokens differently.");

	return (
		<div className={`contextMeter contextMeter--${contextLevel(usage)}`} title={details}>
			<span className="contextMeter__label" id={labelId}>
				Context
			</span>
			<span
				className="contextMeter__bar"
				role="meter"
				aria-labelledby={labelId}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={used}
				aria-valuetext={`${used}% full. ${details}`}
			>
				<span className="contextMeter__fill" style={{ width: `${used}%` }} />
				<span className="contextMeter__mark" style={{ left: `${compressAt}%` }} />
			</span>
			<span className="contextMeter__value" aria-hidden="true">
				{used}% full
			</span>
		</div>
	);
};

export default ContextMeter;
