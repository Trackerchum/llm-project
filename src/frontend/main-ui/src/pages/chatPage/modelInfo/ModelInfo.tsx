import { useId } from "react";
import { ModelDetails } from "../../../fetch/ChatClient";
import {
	formatBytes,
	formatCapabilities,
	formatContextLength,
	formatParameterCount,
	formatQuantization,
	modelPageLink,
} from "./formatModelDetails";
import { findModelDescription } from "./modelDescriptions";
import Icon from "../../../components/icon";
import "./ModelInfo.scss";

interface Props {
	readonly models: string[];
	/** What Ollama reports about each model; may be missing some or all of them. */
	readonly details: ModelDetails[];
	readonly selectedModel: string;
}

/** The facts Ollama gave about a model, as label and value. */
const listFacts = (details: ModelDetails, knowledgeCutoff?: string): Array<[string, string]> => {
	const facts: Array<[string, string | undefined]> = [
		[
			"Parameters",
			details.parameterCount !== undefined ? formatParameterCount(details.parameterCount) : details.parameterSize,
		],
		[
			"Context window",
			details.contextLength !== undefined ? formatContextLength(details.contextLength) : undefined,
		],
		["Can do", details.capabilities?.length ? formatCapabilities(details.capabilities) : undefined],
		["Knows about events up to", knowledgeCutoff],
		["Size on disk", details.sizeBytes !== undefined ? formatBytes(details.sizeBytes) : undefined],
		["Quantization", details.quantization !== undefined ? formatQuantization(details.quantization) : undefined],
		["Family", details.family],
	];
	return facts.filter((fact): fact is [string, string] => fact[1] !== undefined);
};

const ModelCard = ({ details, selected }: { details: ModelDetails; selected: boolean }) => {
	const description = findModelDescription(details.name);
	const pageLink = modelPageLink(details.name);
	const facts = listFacts(details, description?.knowledgeCutoff);
	const capabilities = details.capabilities ?? [];
	const cannotChat = capabilities.length > 0 && !capabilities.includes("completion");

	return (
		<li className={selected ? "modelInfoCard selected" : "modelInfoCard"}>
			<h3>
				{details.name}
				{selected && <span className="modelInfoBadge">Selected</span>}
			</h3>
			{cannotChat && (
				<p className="modelInfoWarning">
					{capabilities.includes("embedding")
						? "This is an embedding model: it turns text into numbers for searching, and can't answer prompts."
						: "Ollama doesn't list chat among this model's capabilities, so it probably can't answer prompts."}
				</p>
			)}
			{description ? (
				<>
					<p>{description.summary}</p>
					<p>
						<strong>Best for:</strong> {description.bestFor}
					</p>
					<p>
						<strong>Keep in mind:</strong> {description.tradeOffs}
					</p>
				</>
			) : (
				<p className="modelInfoNoDescription">
					No description of this model here yet.
					{pageLink && ` See its page on ${pageLink.site} for what it's good at.`}
				</p>
			)}
			{facts.length > 0 && (
				<dl>
					{facts.map(([term, value]) => (
						<div key={term}>
							<dt>{term}</dt>
							<dd>{value}</dd>
						</div>
					))}
				</dl>
			)}
			{pageLink && (
				<a href={pageLink.url} target="_blank" rel="noreferrer">
					Model page on {pageLink.site}
				</a>
			)}
		</li>
	);
};

/** An info button that opens a panel describing each available model. */
const ModelInfo = ({ models, details, selectedModel }: Props) => {
	const popoverId = useId();
	const headingId = useId();

	if (models.length === 0) {
		return null;
	}

	// A native popover sits above everything (nothing clips it), and closes on Esc or a click outside it.
	return (
		<>
			<button
				type="button"
				className="modelInfoButton"
				popoverTarget={popoverId}
				aria-label="About the available models"
				title="What's the difference between these models?"
			>
				<Icon name="info" size={1.1} />
			</button>
			<div id={popoverId} popover="auto" className="modelInfoPopover" role="dialog" aria-labelledby={headingId}>
				<div className="modelInfoHeader">
					<h2 id={headingId}>Available models</h2>
					<button
						type="button"
						className="modelInfoClose"
						popoverTarget={popoverId}
						popoverTargetAction="hide"
						aria-label="Close"
					>
						<Icon name="close" size={1.1} />
					</button>
				</div>
				<p className="modelInfoIntro">
					Models with more parameters usually give better answers, but reply more slowly and need more memory.
					Switch model with the list next to the prompt box.
				</p>
				<ul>
					{models.map((name) => (
						<ModelCard
							key={name}
							details={details.find((model) => model.name === name) ?? { name }}
							selected={name === selectedModel}
						/>
					))}
				</ul>
			</div>
		</>
	);
};

export default ModelInfo;
