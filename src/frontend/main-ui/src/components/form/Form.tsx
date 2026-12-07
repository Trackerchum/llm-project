import { ReactNode } from "react";
import Button from "../button";
import "./Form.scss";

interface Props {
	readonly children: ReactNode;
	readonly submitText: string;
	readonly onSubmit: () => void | Promise<void>;
	readonly submitDisabled?: boolean;
	readonly loading?: boolean;
}

/** A form of stacked fields with a full-width submit button. Enter in any field submits it. */
const Form = ({ children, submitText, onSubmit, submitDisabled, loading }: Props) => {
	return (
		<form
			className="form"
			// The fields check themselves as they're left; the browser's own messages would duplicate them.
			noValidate
			onSubmit={(e) => {
				e.preventDefault();
				if (!submitDisabled && !loading) {
					void onSubmit();
				}
			}}
		>
			<div className="form__fields">{children}</div>
			<Button type="submit" fullWidth disabled={submitDisabled} loading={loading}>
				{submitText}
			</Button>
		</form>
	);
};

export default Form;
