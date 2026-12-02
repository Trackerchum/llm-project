import { AgentErrorResponse } from "./AgentErrorResponse";

/** GET /agent/models */
type AgentModelsResponse = { ok: true; models: string[] } | AgentErrorResponse;

export { type AgentModelsResponse };
