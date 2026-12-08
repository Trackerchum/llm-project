import { ToolCall } from "./ToolCall";

type Message =
	| {
			role: "system";
			content: string;
	  }
	| {
			role: "user";
			content: string;
			/**
			 * The images attached to the message, by id. The images themselves are kept apart from the chat (see
			 * ChatImageDocument), so a chat document stays small however many images its messages have.
			 */
			imageIds?: string[];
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
