import { Express, Response } from "express";
import { AgentErrorResponse } from "../../contracts";
import { AgentError, generateText, generateTitle, listModels, OllamaOps, runAgent, RunAgentDeps } from "../../harness";
import { Controller } from "../Controller";
import { validatePromptRequest } from "./validatePromptRequest";
import { validateRunRequest } from "./validateRunRequest";

type AgentControllerDeps = RunAgentDeps & {
	ollama: RunAgentDeps["ollama"] & OllamaOps;
	/** If set, MCP servers in run requests must be on one of these hosts. */
	mcpAllowedHosts?: string[];
};

export class AgentController extends Controller {
	private readonly deps: AgentControllerDeps;

	constructor(baseUrl: string, deps: AgentControllerDeps) {
		super(baseUrl);
		this.deps = deps;
	}

	private sendError = (res: Response, statusCode: number, error: string, details?: unknown) => {
		const body: AgentErrorResponse = { ok: false, error, ...(details !== undefined ? { details } : {}) };
		return res.status(statusCode).json(body);
	};

	/** Runs `work`, sending its result as JSON or mapping failures to an error response. */
	private respond = async (res: Response, work: () => Promise<object>) => {
		try {
			return res.json({ ok: true, ...(await work()) });
		} catch (error) {
			if (error instanceof AgentError) {
				return this.sendError(res, error.statusCode, error.message, error.details);
			}

			console.error("Unexpected error in agent request.", error);
			return this.sendError(res, 500, "Internal agent error.");
		}
	};

	setupRoutes = (app: Express) => {
		app.post(`${this.baseUrl}/run`, async (req, res) => {
			const validationResult = validateRunRequest(req.body, { allowedMcpHosts: this.deps.mcpAllowedHosts });
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			return this.respond(res, async () => {
				const { response, messages } = await runAgent(validationResult.value, this.deps);
				return { response, messages };
			});
		});

		app.post(`${this.baseUrl}/title`, async (req, res) => {
			const validationResult = validatePromptRequest(req.body);
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			const { model, prompt } = validationResult.value;
			return this.respond(res, async () => ({ title: await generateTitle(this.deps.ollama, model, prompt) }));
		});

		app.post(`${this.baseUrl}/generate`, async (req, res) => {
			const validationResult = validatePromptRequest(req.body);
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			const { model, prompt } = validationResult.value;
			return this.respond(res, async () => ({ response: await generateText(this.deps.ollama, model, prompt) }));
		});

		app.get(`${this.baseUrl}/models`, async (_req, res) =>
			this.respond(res, async () => ({ models: await listModels(this.deps.ollama) })),
		);
	};
}
