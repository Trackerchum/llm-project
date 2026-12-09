import { describe, expect, it } from "vitest";
import { Message } from "../contracts";
import { ensureSystemPrompt, SYSTEM_PROMPT } from "./systemPrompt";

const user: Message = { role: "user", content: "hi" };

describe("ensureSystemPrompt", () => {
	it("prepends the system prompt when there is none", () => {
		expect(ensureSystemPrompt([user])).toEqual([{ role: "system", content: SYSTEM_PROMPT }, user]);
	});

	it("keeps a caller's own system prompt", () => {
		const messages: Message[] = [{ role: "system", content: "Talk like a pirate." }, user];

		expect(ensureSystemPrompt(messages)).toEqual(messages);
	});

	it("replaces an outdated version of the agent's prompt saved with an older chat", () => {
		const old: Message = {
			role: "system",
			content: "You are a chat assistant. Prefer answering directly from general knowledge. Use searchWeb ...",
		};

		expect(ensureSystemPrompt([old, user])).toEqual([{ role: "system", content: SYSTEM_PROMPT }, user]);
	});
});
