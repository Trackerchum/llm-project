import { ToolCall } from "./ToolCall";
import { WebSearchRecord } from "./WebSearchRecord";

type Message =
	| {
			role: "system";
			content: string;
	  }
	| {
			role: "user";
			content: string;
			/**
			 * Images attached to the message, base64-encoded (JPEG or PNG, no `data:` prefix), as Ollama takes them.
			 * Only models with the "vision" capability can read them: the run fails if the message to answer has images
			 * and the model cannot read them, and images on earlier messages are left out for such a model.
			 */
			images?: string[];
			/**
			 * Set by the agent on a message it searched the web for: the evidence its answer was based on, so later
			 * answers in the conversation can still refer to it. For the model only; not meant for display.
			 */
			webSearch?: WebSearchRecord;
	  }
	| {
			role: "assistant";
			content: string;
			tool_calls?: ToolCall[];
	  }
	| {
			role: "tool";
			content: string;
			tool_name: string;
	  };

export { type Message };
