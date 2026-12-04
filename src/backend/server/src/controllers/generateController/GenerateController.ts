import { BaseController } from "@Shared/controllers";
import { measure } from "@Shared/logging";
import { Express } from "express";
import { AgentClient } from "../../clients/agentClient";

export class GenerateController extends BaseController {
	private readonly agentClient: AgentClient;

	constructor(baseUrl: string, agentClient: AgentClient) {
		super(baseUrl);
		this.agentClient = agentClient;
	}

	setupRoutes = (app: Express) => {
		app.get(`${this.baseUrl}/models`, async (_req, res) => {
			const response = await measure("Agent list models", () => this.agentClient.listModels());

			if (response.ok === false) {
				return res
					.status(response.status)
					.json({ ok: false, error: response.error, details: response.details });
			}

			// `details` is what Ollama reports about each model (size, context length, capabilities...), for the UI.
			return res.json({ ok: true, models: response.data.models, details: response.data.details ?? [] });
		});

		app.post(this.baseUrl, async (req, res) => {
			const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
			const model = typeof req.body?.model === "string" ? req.body.model.trim() : "";

			if (!prompt) {
				return res.status(400).json({
					ok: false,
					error: "Error, prompt must be a non-empty string.",
				});
			}

			if (!model) {
				return res.status(400).json({
					ok: false,
					error: "Error, model must be a non-empty string.",
				});
			}

			const response = await measure("Agent generate", () => this.agentClient.generate({ prompt, model }));

			if (response.ok === false) {
				return res
					.status(response.status)
					.json({ ok: false, error: response.error, details: response.details });
			}

			return res.json({ ok: true, response: response.data.response });
		});
	};
}
