import { DragEvent, useId, useLayoutEffect, useRef, useState } from "react";
import Button from "../../../components/button";
import Icon from "../../../components/icon";
import { ModelDetails } from "../../../fetch/ChatClient";
import { isPdf } from "../../../helpers/preparePdf";
import ModelInfo from "../modelInfo";
import "./Composer.scss";

/** An image, or a page of a PDF, attached to the message being written. */
export type Attachment = {
	readonly id: string;
	/** To show it: a data URL. */
	readonly url: string;
	/** What it is, e.g. "report.pdf, page 2". Without it the attachment is named by its position. */
	readonly label?: string;
	/** A short tag shown on the thumbnail, e.g. "PDF p.2". */
	readonly badge?: string;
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
	/** Images or PDFs picked, pasted or dropped. */
	readonly onAddFiles: (files: File[]) => void;
	readonly onRemoveAttachment: (id: string) => void;
	/** Files are still being prepared to send. */
	readonly isAddingFiles?: boolean;
}

/** The tallest the message box grows before it scrolls, in px. */
const maxInputHeight = 200;

/** The files that can be attached: images and PDFs (whose pages are sent as images). */
const attachableFilesIn = (files: FileList | null | undefined): File[] =>
	Array.from(files ?? []).filter((file) => file.type.startsWith("image/") || isPdf(file));

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/**
 * Whether a model can read images. A model whose capabilities aren't known is given the benefit of the doubt: the
 * server says so if it can't.
 */
const canReadImages = (modelDetails: ModelDetails[], model: string): boolean => {
	const capabilities = modelDetails.find((details) => details.name === model)?.capabilities;
	return capabilities === undefined || capabilities.includes("vision");
};

/** The message box, with attached images and PDF pages, the model picker and the send/stop button. */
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
	onAddFiles,
	onRemoveAttachment,
	isAddingFiles = false,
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
		!isAddingFiles;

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
	const removeAttachment = (id: string) => {
		onRemoveAttachment(id);
		// The button pressed is gone with its attachment.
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
				const files = attachableFilesIn(e.dataTransfer.files);
				if (files.length > 0) {
					onAddFiles(files);
				}
			}}
		>
			{attachments.length > 0 && (
				<ul className="composer__attachments" aria-label="Attachments">
					{attachments.map((attachment, n) => {
						const name = attachment.label ?? `Attachment ${n + 1}`;
						return (
							<li key={attachment.id} className="composer__attachment">
								<img
									src={attachment.url}
									alt={name}
									title={attachment.label}
									className="composer__attachmentImage"
								/>
								{attachment.badge && (
									<span className="composer__attachmentBadge" aria-hidden="true">
										{attachment.badge}
									</span>
								)}
								<button
									type="button"
									className="composer__removeAttachment"
									aria-label={`Remove ${attachment.label ?? `attachment ${n + 1}`}`}
									title="Remove"
									onClick={() => removeAttachment(attachment.id)}
								>
									<Icon name="close" size={0.875} />
								</button>
							</li>
						);
					})}
				</ul>
			)}
			{hasUnreadableImages && (
				<p id={noteId} className="composer__note">
					<Icon name="alert" size={1} />
					<span>{selectedModel} can't read images or PDFs. Remove them or choose a model that can.</span>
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
				placeholder={
					attachments.length === 0
						? "Ask anything"
						: attachments.some((attachment) => attachment.badge)
							? "Ask about the attachments"
							: "Ask about the image"
				}
				aria-describedby={hasUnreadableImages ? `${noteId} ${hintId}` : hintId}
				enterKeyHint="send"
				onChange={(e) => onChange(e.target.value)}
				onPaste={(e) => {
					const files = attachableFilesIn(e.clipboardData.files);
					if (canAttachImages && files.length > 0) {
						e.preventDefault();
						onAddFiles(files);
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
							accept="image/*,application/pdf,.pdf"
							multiple
							hidden
							aria-label="Files to attach"
							onChange={(e) => {
								const files = attachableFilesIn(e.target.files);
								// Let the same file be picked again later.
								e.target.value = "";
								if (files.length > 0) {
									onAddFiles(files);
								}
							}}
						/>
						<Button
							variant="ghost"
							icon="image"
							iconOnly
							aria-label="Attach images or PDFs"
							title="Attach images or PDFs (or paste or drop them here)"
							loading={isAddingFiles}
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
