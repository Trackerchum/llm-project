import { ValidationResult } from "./validateRunRequest";

type PromptRequest = { model: string; prompt: string };

/** Shared by /agent/generate and /agent/title, which both take { model, prompt }. */
const validatePromptRequest = (body: unknown): ValidationResult<PromptRequest> => {
	if (!body || typeof body !== "object" || Array.isArray(body)) {
		return { ok: false, error: "Invalid request body." };
	}

	const { model, prompt } = body as { model?: unknown; prompt?: unknown };

	if (typeof prompt !== "string" || !prompt.trim()) {
		return { ok: false, error: "Error, prompt must be a non-empty string." };
	}

	if (typeof model !== "string" || !model.trim()) {
		return { ok: false, error: "Error, model must be a non-empty string." };
	}

	return { ok: true, value: { model: model.trim(), prompt: prompt.trim() } };
};

export { validatePromptRequest, type PromptRequest };
