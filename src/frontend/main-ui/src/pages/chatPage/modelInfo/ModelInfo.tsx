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

type Fact = [string, string];

const withValues = (facts: Array<[string, string | undefined]>): Fact[] =>
	facts.filter((fact): fact is Fact => fact[1] !== undefined);

/** The facts that matter most when picking a model, shown on every card. */
const listKeyFacts = (details: ModelDetails): Fact[] =>
	withValues([
		[
			"Parameters",
			details.parameterCount !== undefined ? formatParameterCount(details.parameterCount) : details.parameterSize,
		],
		[
			"Context window",
			details.contextLength !== undefined ? formatContextLength(details.contextLength) : undefined,
		],
		["Size", details.sizeBytes !== undefined ? formatBytes(details.sizeBytes) : undefined],
		["Supports", details.capabilities?.length ? formatCapabilities(details.capabilities) : undefined],
	]);

/** The rest of what's known about a model, behind "More details". */
const listMoreFacts = (details: ModelDetails, knowledgeCutoff?: string): Fact[] =>
	withValues([
		["Knows about events up to", knowledgeCutoff],
		["Quantization", details.quantization !== undefined ? formatQuantization(details.quantization) : undefined],
		["Family", details.family],
	]);

const FactList = ({ facts }: { facts: Fact[] }) =>
	facts.length > 0 ? (
		<dl>
			{facts.map(([term, value]) => (
				<div key={term}>
					<dt>{term}</dt>
					<dd>{value}</dd>
				</div>
			))}
		</dl>
	) : null;

const ModelCard = ({ details, selected }: { details: ModelDetails; selected: boolean }) => {
	const description = findModelDescription(details.name);
	const pageLink = modelPageLink(details.name);
	const keyFacts = listKeyFacts(details);
	const moreFacts = listMoreFacts(details, description?.knowledgeCutoff);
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
			<FactList facts={keyFacts} />
			<details className="modelInfoMore">
				<summary>
					More details
					<Icon name="chevronDown" size={1} />
				</summary>
				<div className="modelInfoMoreBody">
					{description ? (
						<>
							<p>{description.summary}</p>
							<p>
								<strong>Best for:</strong> {description.bestFor}
							</p>
						</>
					) : (
						<p className="modelInfoNoDescription">
							No description of this model here yet.
							{pageLink && ` See its page on ${pageLink.site} for what it's good at.`}
						</p>
					)}
					<FactList facts={moreFacts} />
					{pageLink && (
						<a href={pageLink.url} target="_blank" rel="noreferrer">
							Model page on {pageLink.site}
						</a>
					)}
				</div>
			</details>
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
					Models with more parameters usually give better answers, but reply more slowly. Switch model with
					the list next to the prompt box.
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
