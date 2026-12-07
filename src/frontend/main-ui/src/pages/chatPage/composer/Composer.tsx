import { useId, useLayoutEffect, useRef } from "react";
import Button from "../../../components/button";
import { ModelDetails } from "../../../fetch/ChatClient";
import ModelInfo from "../modelInfo";
import "./Composer.scss";

interface Props {
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly onSubmit: () => void;
	/** Stops the answer being written. */
	readonly onCancel: () => void;
	/** An answer is being written: the send button becomes a stop button. */
	readonly isBusy: boolean;
	readonly models: string[];
	readonly modelDetails: ModelDetails[];
	readonly selectedModel: string;
	readonly onModelChange: (model: string) => void;
}

/** The tallest the message box grows before it scrolls, in px. */
const maxInputHeight = 200;

/** The message box, with the model picker and the send/stop button. */
const Composer = ({
	value,
	onChange,
	onSubmit,
	onCancel,
	isBusy,
	models,
	modelDetails,
	selectedModel,
	onModelChange,
}: Props) => {
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const inputId = useId();
	const modelId = useId();
	const hintId = useId();

	// Grow with the text, up to a limit.
	useLayoutEffect(() => {
		const input = inputRef.current;
		if (!input) {
			return;
		}
		input.style.height = "auto";
		input.style.height = `${Math.min(input.scrollHeight, maxInputHeight)}px`;
	}, [value]);

	const canSend = value.trim().length > 0 && selectedModel.length > 0;

	// The send and stop buttons swap as they're pressed, so put focus back in the box rather than lose it.
	const submit = () => {
		if (canSend && !isBusy) {
			onSubmit();
		}
		inputRef.current?.focus();
	};
	const cancel = () => {
		onCancel();
		inputRef.current?.focus();
	};

	return (
		<form
			className={isBusy ? "composer composer--busy" : "composer"}
			onSubmit={(e) => {
				e.preventDefault();
				submit();
			}}
		>
			<label htmlFor={inputId} className="visually-hidden">
				Message
			</label>
			<textarea
				id={inputId}
				ref={inputRef}
				name="promptText"
				className="composer__input"
				rows={1}
				value={value}
				placeholder="Ask anything"
				aria-describedby={hintId}
				enterKeyHint="send"
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					// Not while an input method is composing a character: there Enter confirms the character.
					if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
						e.preventDefault();
						submit();
					} else if (e.key === "Escape" && isBusy) {
						e.preventDefault();
						cancel();
					}
				}}
			/>
			<div className="composer__toolbar">
				<div className="composer__model">
					<label htmlFor={modelId} className="visually-hidden">
						Model
					</label>
					<select
						id={modelId}
						name="selectedModel"
						className="composer__select"
						value={selectedModel}
						disabled={models.length === 0}
						onChange={(e) => onModelChange(e.target.value)}
					>
						{models.length > 0 ? (
							models.map((model) => (
								<option key={model} value={model}>
									{model}
								</option>
							))
						) : (
							<option value="">No models found</option>
						)}
					</select>
					<ModelInfo models={models} details={modelDetails} selectedModel={selectedModel} />
				</div>
				<p id={hintId} className="composer__hint">
					{isBusy ? "Esc to stop" : "Enter to send, Shift + Enter for a new line"}
				</p>
				{isBusy ? (
					<Button
						variant="secondary"
						icon="stop"
						iconOnly
						aria-label="Stop"
						title="Stop and discard this answer (Esc)"
						onClick={cancel}
					/>
				) : (
					<Button
						type="submit"
						icon="send"
						iconOnly
						aria-label="Send"
						title="Send (Enter)"
						disabled={!canSend}
					/>
				)}
			</div>
		</form>
	);
};

export default Composer;
