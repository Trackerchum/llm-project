import { DragEvent, useId, useLayoutEffect, useRef, useState } from "react";
import Button from "../../../components/button";
import Icon from "../../../components/icon";
import { ModelDetails } from "../../../fetch/ChatClient";
import ModelInfo from "../modelInfo";
import "./Composer.scss";

/** An image attached to the message being written. */
export type Attachment = {
	readonly id: string;
	/** To show it: a data URL. */
	readonly url: string;
};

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
	readonly attachments: Attachment[];
	/** Images picked, pasted or dropped. */
	readonly onAddImages: (files: File[]) => void;
	readonly onRemoveImage: (id: string) => void;
	/** Images are still being prepared to send. */
	readonly isAddingImages?: boolean;
}

/** The tallest the message box grows before it scrolls, in px. */
const maxInputHeight = 200;

const imagesIn = (files: FileList | null | undefined): File[] =>
	Array.from(files ?? []).filter((file) => file.type.startsWith("image/"));

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/**
 * Whether a model can read images. A model whose capabilities aren't known is given the benefit of the doubt: the
 * server says so if it can't.
 */
const canReadImages = (modelDetails: ModelDetails[], model: string): boolean => {
	const capabilities = modelDetails.find((details) => details.name === model)?.capabilities;
	return capabilities === undefined || capabilities.includes("vision");
};

/** The message box, with attached images, the model picker and the send/stop button. */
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
	attachments,
	onAddImages,
	onRemoveImage,
	isAddingImages = false,
}: Props) => {
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const inputId = useId();
	const modelId = useId();
	const hintId = useId();
	const noteId = useId();
	const [isDraggingOver, setIsDraggingOver] = useState(false);

	// Grow with the text, up to a limit.
	useLayoutEffect(() => {
		const input = inputRef.current;
		if (!input) {
			return;
		}
		input.style.height = "auto";
		input.style.height = `${Math.min(input.scrollHeight, maxInputHeight)}px`;
	}, [value]);

	const canAttachImages = selectedModel.length > 0 && canReadImages(modelDetails, selectedModel);
	const hasUnreadableImages = attachments.length > 0 && !canAttachImages;
	const canSend =
		(value.trim().length > 0 || attachments.length > 0) &&
		selectedModel.length > 0 &&
		!hasUnreadableImages &&
		!isAddingImages;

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
	const removeImage = (id: string) => {
		onRemoveImage(id);
		// The button pressed is gone with its image.
		inputRef.current?.focus();
	};

	const classes = ["composer", isBusy && "composer--busy", isDraggingOver && "composer--dropTarget"]
		.filter(Boolean)
		.join(" ");

	return (
		<form
			className={classes}
			onSubmit={(e) => {
				e.preventDefault();
				submit();
			}}
			onDragOver={(e) => {
				if (canAttachImages && hasFiles(e)) {
					e.preventDefault();
					e.dataTransfer.dropEffect = "copy";
					setIsDraggingOver(true);
				}
			}}
			onDragLeave={(e) => {
				// Only when leaving the composer, not when moving between its children.
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
					setIsDraggingOver(false);
				}
			}}
			onDrop={(e) => {
				setIsDraggingOver(false);
				if (!canAttachImages || !hasFiles(e)) {
					return;
				}
				e.preventDefault();
				const files = imagesIn(e.dataTransfer.files);
				if (files.length > 0) {
					onAddImages(files);
				}
			}}
		>
			{attachments.length > 0 && (
				<ul className="composer__attachments" aria-label="Attached images">
					{attachments.map((attachment, n) => (
						<li key={attachment.id} className="composer__attachment">
							<img
								src={attachment.url}
								alt={`Attachment ${n + 1}`}
								className="composer__attachmentImage"
							/>
							<button
								type="button"
								className="composer__removeAttachment"
								aria-label={`Remove attachment ${n + 1}`}
								title="Remove image"
								onClick={() => removeImage(attachment.id)}
							>
								<Icon name="close" size={0.875} />
							</button>
						</li>
					))}
				</ul>
			)}
			{hasUnreadableImages && (
				<p id={noteId} className="composer__note">
					<Icon name="alert" size={1} />
					<span>{selectedModel} can't read images. Remove them or choose a model that can.</span>
				</p>
			)}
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
				placeholder={attachments.length > 0 ? "Ask about the image" : "Ask anything"}
				aria-describedby={hasUnreadableImages ? `${noteId} ${hintId}` : hintId}
				enterKeyHint="send"
				onChange={(e) => onChange(e.target.value)}
				onPaste={(e) => {
					const files = imagesIn(e.clipboardData.files);
					if (canAttachImages && files.length > 0) {
						e.preventDefault();
						onAddImages(files);
					}
				}}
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
				{canAttachImages && (
					<>
						<input
							ref={fileInputRef}
							type="file"
							accept="image/*"
							multiple
							hidden
							aria-label="Images to attach"
							onChange={(e) => {
								const files = imagesIn(e.target.files);
								// Let the same file be picked again later.
								e.target.value = "";
								if (files.length > 0) {
									onAddImages(files);
								}
							}}
						/>
						<Button
							variant="ghost"
							icon="image"
							iconOnly
							aria-label="Attach images"
							title="Attach images (or paste or drop them here)"
							loading={isAddingImages}
							onClick={() => fileInputRef.current?.click()}
						/>
					</>
				)}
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
					<ModelInfo
						models={models}
						details={modelDetails}
						selectedModel={selectedModel}
						onModelChange={onModelChange}
					/>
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
