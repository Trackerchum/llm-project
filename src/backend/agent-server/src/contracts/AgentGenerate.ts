import { AgentErrorResponse } from "./AgentErrorResponse";

/** POST /agent/generate: a single prompt/completion with no system prompt, history or tools. */
type AgentGenerateRequest = {
	model: string;
	prompt: string;
};

type AgentGenerateResponse = { ok: true; response: string } | AgentErrorResponse;

export { type AgentGenerateRequest, type AgentGenerateResponse };
