import React from "react";
import useFieldIds from "../useFieldIds";
import { FieldError, FieldLabel } from "../FieldMessages";
import "../Field.scss";

interface Props {
	readonly value: string;
	readonly onChange: (newValue: string) => void;
	readonly name: string;
	readonly labelText: string;
	readonly placeholder?: string;
	readonly onBlur?: React.FocusEventHandler<HTMLTextAreaElement>;
	readonly errorText?: string;
	readonly hint?: string;
	readonly disabled?: boolean;
	readonly required?: boolean;
	readonly rows?: number;
}

const TextArea = ({
	value,
	onChange,
	name,
	labelText,
	placeholder,
	onBlur,
	errorText,
	hint,
	disabled,
	required,
	rows = 4,
}: Props) => {
	const { id, hintId, errorId, describedBy } = useFieldIds(hint, errorText);

	return (
		<div className="field">
			<FieldLabel htmlFor={id} text={labelText} required={required} />
			{hint && (
				<p id={hintId} className="field__hint">
					{hint}
				</p>
			)}
			<textarea
				id={id}
				className="field__control"
				name={name}
				value={value}
				placeholder={placeholder}
				disabled={disabled}
				required={required}
				rows={rows}
				spellCheck={false}
				aria-invalid={errorText ? true : undefined}
				aria-describedby={describedBy}
				onBlur={onBlur}
				onChange={(e) => onChange(e.target.value)}
			/>
			<FieldError id={errorId} text={errorText} />
		</div>
	);
};

export default TextArea;
