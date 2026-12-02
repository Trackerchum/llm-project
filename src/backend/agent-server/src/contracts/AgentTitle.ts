import { AgentErrorResponse } from "./AgentErrorResponse";

/** POST /agent/title: summarises `prompt` (usually the first user message of a chat) into a short title. */
type AgentTitleRequest = {
	model: string;
	prompt: string;
};

type AgentTitleResponse = { ok: true; title: string } | AgentErrorResponse;

export { type AgentTitleRequest, type AgentTitleResponse };
