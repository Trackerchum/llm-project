import { Message } from "../contracts";
import { OllamaChatSuccess, OllamaError, OllamaGenerateResult, OllamaListModelsResult, OllamaTool } from "./types";

type FailureCause = { message: string; code?: unknown };

const toCause = (err: any): FailureCause => ({
	message: String(err?.cause?.message ?? ""),
	code: err?.cause?.code,
});

export class OllamaClient {
	private readonly endpoint: string;
	private readonly stream: boolean;

	constructor(endpoint: string) {
		this.endpoint = endpoint;
		this.stream = false;
	}

	generate = async (prompt: string, model: string): Promise<OllamaGenerateResult> => {
		try {
			const response = await fetch(new URL("/api/generate", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					model,
					prompt,
					stream: this.stream,
				}),
			});

			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					status: response.status,
					body: await response.text(),
				};
			}

			const payload = (await response.json()) as { response?: string };
			return { ok: true, response: payload.response ?? "" };
		} catch (err: any) {
			return {
				ok: false,
				error: String(err?.message ?? err),
				cause: toCause(err),
			};
		}
	};

	listModels = async (): Promise<OllamaListModelsResult> => {
		try {
			const response = await fetch(new URL("/api/tags", this.endpoint).toString());

			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					status: response.status,
					body: await response.text(),
				};
			}

			const payload = (await response.json()) as {
				models?: Array<{ name?: string }>;
			};
			const models = Array.isArray(payload.models)
				? payload.models
						.map((model) => model?.name)
						.filter((name): name is string => typeof name === "string" && name.trim().length > 0)
				: [];

			return { ok: true, models };
		} catch (err: any) {
			return {
				ok: false,
				error: String(err?.message ?? err),
				cause: toCause(err),
			};
		}
	};

	chat = async (
		chat: { messages: Message[]; tools?: OllamaTool[] },
		model: string,
	): Promise<OllamaChatSuccess | OllamaError> => {
		try {
			const response = await fetch(new URL("/api/chat", this.endpoint).toString(), {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					model,
					stream: this.stream,
					...chat,
				}),
			});
			if (!response.ok) {
				return {
					ok: false,
					error: "ollama_error",
					statusCode: response.status,
					body: await response.text(),
				};
			}

			return {
				ok: true,
				response: await response.json(),
			};
		} catch (err: any) {
			// Network-level failures (e.g. ECONNREFUSED) have no HTTP status, so report a bad gateway.
			return {
				ok: false,
				error: String(err?.message ?? err),
				statusCode: 502,
				body: String(err?.cause?.message ?? ""),
			};
		}
	};
}
