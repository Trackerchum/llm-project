import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModelDetails } from "../../../fetch/ChatClient";
import Composer, { Attachment } from "./Composer";

const visionModel: ModelDetails = { name: "llama3.1:8b", capabilities: ["completion", "vision"] };
const textModel: ModelDetails = { name: "llama3.1:8b", capabilities: ["completion"] };

const renderComposer = ({
	isBusy = false,
	initialValue = "",
	modelDetails = [] as ModelDetails[],
	attachments = [] as Attachment[],
} = {}) => {
	const onSubmit = jest.fn();
	const onCancel = jest.fn();
	const onAddImages = jest.fn();
	const onRemoveImage = jest.fn();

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
				modelDetails={modelDetails}
				selectedModel="llama3.1:8b"
				onModelChange={() => {}}
				attachments={attachments}
				onAddImages={onAddImages}
				onRemoveImage={onRemoveImage}
			/>
		);
	};

	render(<Harness />);
	return {
		onSubmit,
		onCancel,
		onAddImages,
		onRemoveImage,
		input: screen.getByRole("textbox", { name: "Message" }),
	};
};

const image = (name: string, type = "image/png") => new File(["image"], name, { type });

test("offers to attach images to a model that can read them", () => {
	renderComposer({ modelDetails: [visionModel] });
	expect(screen.getByRole("button", { name: "Attach images" })).toBeInTheDocument();
});

test("doesn't offer to attach images to a model that can't read them", () => {
	renderComposer({ modelDetails: [textModel] });
	expect(screen.queryByRole("button", { name: "Attach images" })).not.toBeInTheDocument();
});

test("attaches picked images, leaving out other files", () => {
	const { onAddImages } = renderComposer({ modelDetails: [visionModel] });
	const fileInput = screen.getByLabelText("Images to attach");

	userEvent.upload(fileInput, [image("a.png"), new File(["text"], "notes.txt", { type: "text/plain" })], undefined, {
		applyAccept: false,
	});

	expect(onAddImages).toHaveBeenCalledWith([expect.objectContaining({ name: "a.png" })]);
});

test("attaches pasted images", () => {
	const { onAddImages, input } = renderComposer({ modelDetails: [visionModel] });

	fireEvent.paste(input, { clipboardData: { files: [image("pasted.png")] } });

	expect(onAddImages).toHaveBeenCalledWith([expect.objectContaining({ name: "pasted.png" })]);
});

test("shows attached images, each with a button to remove it, and sends them without text", () => {
	const { onRemoveImage, onSubmit } = renderComposer({
		modelDetails: [visionModel],
		attachments: [
			{ id: "one", url: "data:image/jpeg;base64,AAAA" },
			{ id: "two", url: "data:image/jpeg;base64,BBBB" },
		],
	});

	expect(screen.getByRole("img", { name: "Attachment 2" })).toBeInTheDocument();
	userEvent.click(screen.getByRole("button", { name: "Remove attachment 1" }));
	expect(onRemoveImage).toHaveBeenCalledWith("one");

	userEvent.click(screen.getByRole("button", { name: "Send" }));
	expect(onSubmit).toHaveBeenCalledTimes(1);
});

test("won't send images to a model that can't read them, and says why", () => {
	renderComposer({
		initialValue: "What is this?",
		modelDetails: [textModel],
		attachments: [{ id: "one", url: "data:image/jpeg;base64,AAAA" }],
	});

	expect(screen.getByText(/can't read images/)).toBeInTheDocument();
	expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
});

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
