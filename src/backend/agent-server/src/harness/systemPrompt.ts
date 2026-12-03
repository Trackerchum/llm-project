import { Message } from "../contracts";

const SYSTEM_PROMPT =
	"You are a chat assistant. Answer directly from general knowledge when you can. " +
	"When web search results are included with the user's message, base your answer on them and cite them as " +
	"instructed there; they are more current than your training data. " +
	"Call a tool only when the user asks for something an available tool provides " +
	"(for example the current date or time, a GUID, a hash or a random number). " +
	"If no tool is needed, do not call any tools. If you call a tool, never invent the result. " +
	"Never output pseudo tool-call JSON like {name, parameters} in assistant text; " +
	"use actual tool calls instead. " +
	"When a tool response is present, it is authoritative. " +
	"Your very next assistant message must directly answer using that tool output. " +
	"For output-producing requests (for example GUIDs, random numbers, hashes, date, time), " +
	"return the produced value(s) clearly and do not replace them with explanations of how you would do it. " +
	"Do not claim inability, do not mention browser/runtime limitations, do not ask to try again, " +
	"and do not suggest installing libraries when a valid tool result already exists. " +
	"Never claim you cannot access real-time data when a tool response or search results are available.";

/**
 * The start of system prompts this agent used to add. Chats saved with one of them get the current prompt instead,
 * so they stop referring to tools that no longer exist (the old prompt told the model to call searchWeb).
 */
const PREVIOUS_SYSTEM_PROMPT_STARTS = ["You are a chat assistant. Prefer answering directly from general knowledge."];

/**
 * Returns a copy of `messages` that starts with a system message: the caller's own if it has one, otherwise the
 * agent's (replacing an outdated version of the agent's).
 */
const ensureSystemPrompt = (messages: Message[]): Message[] => {
	const [first, ...rest] = messages;
	if (first?.role !== "system") {
		return [{ role: "system", content: SYSTEM_PROMPT }, ...messages];
	}
	if (PREVIOUS_SYSTEM_PROMPT_STARTS.some((start) => first.content.startsWith(start))) {
		return [{ role: "system", content: SYSTEM_PROMPT }, ...rest];
	}
	return [...messages];
};

export { SYSTEM_PROMPT, ensureSystemPrompt };
