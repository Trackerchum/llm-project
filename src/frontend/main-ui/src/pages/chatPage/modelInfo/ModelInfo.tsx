import { useId, useRef } from "react";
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
import Button from "../../../components/button";
import Icon from "../../../components/icon";
import "./ModelInfo.scss";

interface Props {
	readonly models: string[];
	/** What Ollama reports about each model; may be missing some or all of them. */
	readonly details: ModelDetails[];
	readonly selectedModel: string;
	readonly onModelChange: (model: string) => void;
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

interface ModelCardProps {
	readonly details: ModelDetails;
	readonly selected: boolean;
	readonly onSelect: () => void;
}

const ModelCard = ({ details, selected, onSelect }: ModelCardProps) => {
	const description = findModelDescription(details.name);
	const pageLink = modelPageLink(details.name);
	const keyFacts = listKeyFacts(details);
	const moreFacts = listMoreFacts(details, description?.knowledgeCutoff);
	const capabilities = details.capabilities ?? [];
	const cannotChat = capabilities.length > 0 && !capabilities.includes("completion");

	return (
		<li className={selected ? "modelInfoCard selected" : "modelInfoCard"}>
			<div className="modelInfoCardHeader">
				<h3>
					{details.name}
					{selected && <span className="modelInfoBadge">Selected</span>}
				</h3>
				{!selected && (
					<Button variant="secondary" size="sm" icon="check" onClick={onSelect}>
						Use this model<span className="visually-hidden">: {details.name}</span>
					</Button>
				)}
			</div>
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

/** An info button that opens a panel describing each available model, where one can also be picked. */
const ModelInfo = ({ models, details, selectedModel, onModelChange }: Props) => {
	const popoverId = useId();
	const headingId = useId();
	const popoverRef = useRef<HTMLDivElement>(null);

	// Closing the popover hands focus back to the info button, next to the model list showing the new choice.
	const selectModel = (name: string) => {
		onModelChange(name);
		// TypeScript's DOM types here predate the Popover API.
		(popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null)?.hidePopover?.();
	};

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
			<div
				ref={popoverRef}
				id={popoverId}
				popover="auto"
				className="modelInfoPopover"
				role="dialog"
				aria-labelledby={headingId}
			>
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
					Models with more parameters usually give better answers, but reply more slowly. Pick one here, or
					with the list next to the prompt box.
				</p>
				<ul>
					{models.map((name) => (
						<ModelCard
							key={name}
							details={details.find((model) => model.name === name) ?? { name }}
							selected={name === selectedModel}
							onSelect={() => selectModel(name)}
						/>
					))}
				</ul>
			</div>
		</>
	);
};

export default ModelInfo;
