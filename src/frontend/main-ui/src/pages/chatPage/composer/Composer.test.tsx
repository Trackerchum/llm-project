import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Composer from "./Composer";

const renderComposer = ({ isBusy = false, initialValue = "" } = {}) => {
	const onSubmit = jest.fn();
	const onCancel = jest.fn();

	const Harness = () => {
		const [value, setValue] = useState(initialValue);
		return (
			<Composer
				value={value}
				onChange={setValue}
				onSubmit={onSubmit}
				onCancel={onCancel}
				isBusy={isBusy}
				models={["llama3.1:8b", "llama3.2:1b"]}
				modelDetails={[]}
				selectedModel="llama3.1:8b"
				onModelChange={() => {}}
			/>
		);
	};

	render(<Harness />);
	return { onSubmit, onCancel, input: screen.getByRole("textbox", { name: "Message" }) };
};

test("labels the message box and the model picker", () => {
	renderComposer();

	expect(screen.getByRole("textbox", { name: "Message" })).toBeInTheDocument();
	expect(screen.getByRole("combobox", { name: "Model" })).toHaveValue("llama3.1:8b");
});

test("can't send an empty message", () => {
	const { onSubmit, input } = renderComposer();

	expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
	userEvent.type(input, "   {enter}");
	expect(onSubmit).not.toHaveBeenCalled();
});

test("sends on Enter, and Shift+Enter starts a new line", () => {
	const { onSubmit, input } = renderComposer();

	userEvent.type(input, "Hello{shift}{enter}{/shift}there");
	expect(input).toHaveValue("Hello\nthere");
	expect(onSubmit).not.toHaveBeenCalled();

	userEvent.type(input, "{enter}");
	expect(onSubmit).toHaveBeenCalledTimes(1);
});

test("sends with the Send button", () => {
	const { onSubmit } = renderComposer({ initialValue: "Hello" });

	userEvent.click(screen.getByRole("button", { name: "Send" }));
	expect(onSubmit).toHaveBeenCalledTimes(1);
});

test("while an answer is written, offers Stop instead of Send, and Esc stops it", () => {
	const { onCancel, input } = renderComposer({ isBusy: true });

	expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
	userEvent.click(screen.getByRole("button", { name: "Stop" }));
	expect(onCancel).toHaveBeenCalledTimes(1);

	userEvent.type(input, "{esc}");
	expect(onCancel).toHaveBeenCalledTimes(2);
});
