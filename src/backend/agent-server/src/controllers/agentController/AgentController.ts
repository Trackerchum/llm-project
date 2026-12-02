import { Express } from "express";
import { AgentErrorResponse, AgentRunResponse } from "../../contracts";
import { AgentError, runAgent, RunAgentDeps } from "../../harness";
import { Controller } from "../Controller";
import { validateRunRequest } from "./validateRunRequest";

export class AgentController extends Controller {
	private readonly deps: RunAgentDeps;

	constructor(baseUrl: string, deps: RunAgentDeps) {
		super(baseUrl);
		this.deps = deps;
	}

	setupRoutes = (app: Express) => {
		app.post(`${this.baseUrl}/run`, async (req, res) => {
			const validationResult = validateRunRequest(req.body);
			if (validationResult.ok === false) {
				const body: AgentErrorResponse = { ok: false, error: validationResult.error };
				return res.status(400).json(body);
			}

			try {
				const result = await runAgent(validationResult.value, this.deps);
				const body: AgentRunResponse = result;
				return res.json(body);
			} catch (error) {
				if (error instanceof AgentError) {
					const body: AgentErrorResponse = { ok: false, error: error.message, details: error.details };
					return res.status(error.statusCode).json(body);
				}

				console.error("Unexpected error while running agent.", error);
				const body: AgentErrorResponse = { ok: false, error: "Internal agent error." };
				return res.status(500).json(body);
			}
		});
	};
}
