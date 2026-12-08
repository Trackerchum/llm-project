import { checkImage, MAX_IMAGES_PER_MESSAGE } from "../../chatImages";
import { ChatPostBodyValidationResult } from "./ChatPostBodyValidationResult";

const maxPromptLength = 8000;

const validateChatPostBody = (body: unknown): ChatPostBodyValidationResult => {
	if (!body || typeof body !== "object" || Array.isArray(body)) {
		return { ok: false, error: "Invalid request body." };
	}

	const {
		prompt,
		chatId,
		model,
		images = [],
	} = body as {
		prompt?: unknown;
		chatId?: unknown;
		model?: unknown;
		images?: unknown;
	};

	if (!Array.isArray(images)) {
		return { ok: false, error: "Error, images must be an array." };
	}

	if (images.length > MAX_IMAGES_PER_MESSAGE) {
		return { ok: false, error: `Error, a message can have at most ${MAX_IMAGES_PER_MESSAGE} images.` };
	}

	for (const [index, image] of images.entries()) {
		const problem = checkImage(image);
		if (problem) {
			return { ok: false, error: `Error, image ${index + 1} ${problem}` };
		}
	}

	// A message may be images alone.
	if (typeof prompt !== "string" || (prompt.trim().length === 0 && images.length === 0)) {
		return { ok: false, error: "Error, prompt must be a non-empty string." };
	}

	if (prompt.length > maxPromptLength) {
		return { ok: false, error: `Error, prompt must be ${maxPromptLength} characters or fewer.` };
	}

	if (typeof chatId !== "string") {
		return { ok: false, error: "Error, chatId must be a string." };
	}

	if (typeof model !== "string" || model.trim().length === 0) {
		return { ok: false, error: "Error, model must be a non-empty string." };
	}

	return {
		ok: true,
		value: {
			prompt: prompt.trim(),
			chatId: chatId.trim(),
			model: model.trim(),
			images: images as string[],
		},
	};
};

export { validateChatPostBody };
