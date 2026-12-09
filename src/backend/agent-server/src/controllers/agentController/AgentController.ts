import { Express, Response } from "express";
import { AgentErrorResponse, AgentRunRequest, AgentRunStreamEvent } from "../../contracts";
import { AgentError, generateText, generateTitle, listModels, OllamaOps, runAgent, RunAgentDeps } from "../../harness";
import { log } from "../../telemetry";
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

	/** Maps a thrown error to the status, message and details to report. */
	private toFailure = (error: unknown): { statusCode: number; error: string; details?: unknown } => {
		if (error instanceof AgentError) {
			return { statusCode: error.statusCode, error: error.message, details: error.details };
		}

		log.error("Unexpected error in agent request", {}, error);
		return { statusCode: 500, error: "Internal agent error." };
	};

	/** Runs `work`, sending its result as JSON or mapping failures to an error response. */
	private respond = async (res: Response, work: () => Promise<object>) => {
		try {
			return res.json({ ok: true, ...(await work()) });
		} catch (error) {
			const failure = this.toFailure(error);
			return this.sendError(res, failure.statusCode, failure.error, failure.details);
		}
	};

	/**
	 * Runs the agent, streaming its progress as NDJSON (see AgentRunStream). The response only switches to a stream
	 * at the first event, so failures before that (bad MCP server, unknown model) still get a proper HTTP status.
	 */
	private respondWithStream = async (res: Response, request: AgentRunRequest): Promise<void> => {
		const abortController = new AbortController();
		res.on("close", () => {
			if (!res.writableFinished) {
				abortController.abort();
			}
		});

		const send = (event: AgentRunStreamEvent) => {
			if (res.destroyed) {
				return;
			}
			if (!res.headersSent) {
				res.status(200);
				res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
				res.setHeader("Cache-Control", "no-cache");
				res.flushHeaders();
			}
			res.write(`${JSON.stringify(event)}\n`);
		};

		try {
			const { response, messages, compression, contextUsage } = await runAgent(request, this.deps, {
				onEvent: send,
				signal: abortController.signal,
			});
			send({
				type: "done",
				response,
				messages,
				...(compression ? { compression } : {}),
				...(contextUsage ? { contextUsage } : {}),
			});
			res.end();
		} catch (error) {
			if (abortController.signal.aborted) {
				return;
			}
			const failure = this.toFailure(error);
			if (!res.headersSent) {
				this.sendError(res, failure.statusCode, failure.error, failure.details);
				return;
			}
			send({ type: "error", ...failure });
			res.end();
		}
	};

	setupRoutes = (app: Express) => {
		app.post(`${this.baseUrl}/run`, async (req, res) => {
			const validationResult = validateRunRequest(req.body, { allowedMcpHosts: this.deps.mcpAllowedHosts });
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			return this.respond(res, async () => {
				const { ok: _ok, ...result } = await runAgent(validationResult.value, this.deps);
				return result;
			});
		});

		app.post(`${this.baseUrl}/run/stream`, async (req, res) => {
			const validationResult = validateRunRequest(req.body, { allowedMcpHosts: this.deps.mcpAllowedHosts });
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			return this.respondWithStream(res, validationResult.value);
		});

		app.post(`${this.baseUrl}/title`, async (req, res) => {
			const validationResult = validatePromptRequest(req.body);
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			const { model, prompt } = validationResult.value;
			return this.respond(res, async () => ({
				title: await generateTitle(this.deps.ollama, model, prompt, this.deps.modelOptions),
			}));
		});

		app.post(`${this.baseUrl}/generate`, async (req, res) => {
			const validationResult = validatePromptRequest(req.body);
			if (validationResult.ok === false) {
				return this.sendError(res, 400, validationResult.error);
			}

			const { model, prompt } = validationResult.value;
			return this.respond(res, async () => ({
				response: await generateText(this.deps.ollama, model, prompt, this.deps.modelOptions),
			}));
		});

		app.get(`${this.baseUrl}/models`, async (_req, res) =>
			this.respond(res, async () => {
				const details = await listModels(this.deps.ollama);
				return { models: details.map((model) => model.name), details };
			}),
		);
	};
}
