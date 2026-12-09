// Public contract of the agent-server. This folder must stay dependency-free (types only) so it can be
// extracted into a standalone package/SDK later.
import { Message } from "./Message";
import { ToolCall } from "./ToolCall";

export { type Message, type ToolCall };
export type { McpServerConfig } from "./McpServerConfig";
export type { WebSearchRecord } from "./WebSearchRecord";
export type { AgentErrorResponse } from "./AgentErrorResponse";
export type {
	AgentRunRequest,
	AgentRunSuccess,
	AgentRunResponse,
	ContextCompression,
	ContextUsage,
	WebSearchMode,
} from "./AgentRun";
export type { AgentRunStreamEvent, AgentRunProgressEvent } from "./AgentRunStream";
export type { AgentModelDetails, AgentModelsResponse } from "./AgentModels";
export type { AgentGenerateRequest, AgentGenerateResponse } from "./AgentGenerate";
export type { AgentTitleRequest, AgentTitleResponse } from "./AgentTitle";
