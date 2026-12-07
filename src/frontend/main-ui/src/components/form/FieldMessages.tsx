import Icon from "../icon";

interface LabelProps {
	readonly htmlFor: string;
	readonly text: string;
	readonly required?: boolean;
}

export const FieldLabel = ({ htmlFor, text, required }: LabelProps) => (
	<label htmlFor={htmlFor} className="field__label">
		{text}
		{/* The control's required attribute tells screen readers; the asterisk is for sighted users. */}
		{required && (
			<span className="field__required" aria-hidden="true">
				*
			</span>
		)}
	</label>
);

interface ErrorProps {
	readonly id: string;
	readonly text?: string;
}

export const FieldError = ({ id, text }: ErrorProps) => (
	<p id={id} className="field__error" aria-live="polite">
		{text && (
			<>
				<Icon name="alert" size={1} />
				<span>{text}</span>
			</>
		)}
	</p>
);
