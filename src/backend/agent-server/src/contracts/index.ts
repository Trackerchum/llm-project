// Public contract of the agent-server. This folder must stay dependency-free (types only) so it can be
// extracted into a standalone package/SDK later.
import { Message } from "./Message";
import { ToolCall } from "./ToolCall";

export { type Message, type ToolCall };
export type { McpServerConfig } from "./McpServerConfig";
export type { AgentRunRequest, AgentRunSuccess, AgentRunResponse, AgentErrorResponse } from "./AgentRun";
