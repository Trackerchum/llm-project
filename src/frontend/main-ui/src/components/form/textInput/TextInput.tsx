import React, { HTMLAttributes } from "react";
import useFieldIds from "../useFieldIds";
import { FieldError, FieldLabel } from "../FieldMessages";
import "../Field.scss";

interface Props {
	readonly value: string;
	readonly onChange: (newValue: string) => void;
	readonly name: string;
	readonly labelText: string;
	readonly placeholder?: string;
	readonly onBlur?: React.FocusEventHandler<HTMLInputElement>;
	readonly errorText?: string;
	/** Help shown under the label, such as the rules a password must follow. */
	readonly hint?: string;
	readonly type?: string;
	readonly disabled?: boolean;
	readonly required?: boolean;
	/** Lets browsers and password managers fill the field in, e.g. "email", "current-password". */
	readonly autoComplete?: string;
	readonly inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
	readonly onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
	readonly appendElement?: React.ReactNode;
}

const TextInput = ({
	value,
	onChange,
	name,
	labelText,
	placeholder,
	onBlur,
	errorText,
	hint,
	type = "text",
	disabled,
	required,
	autoComplete,
	inputMode,
	onKeyDown,
	appendElement,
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
			<input
				id={id}
				className="field__control"
				name={name}
				type={type}
				value={value}
				placeholder={placeholder}
				disabled={disabled}
				required={required}
				autoComplete={autoComplete}
				inputMode={inputMode}
				aria-invalid={errorText ? true : undefined}
				aria-describedby={describedBy}
				onBlur={onBlur}
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={onKeyDown}
			/>
			{appendElement}
			<FieldError id={errorId} text={errorText} />
		</div>
	);
};

export default TextInput;
