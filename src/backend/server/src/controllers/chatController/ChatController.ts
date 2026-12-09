import { randomUUID } from "node:crypto";
import { Express, Request, Response } from "express";
import type { AgentRunProgressEvent } from "@AgentContracts";
import { BaseController } from "@Shared/controllers/BaseController";
import { measure } from "@Shared/logging";
import { imageIdsIn, withImageData, withImageIds } from "../../chatImages";
import { AgentClient } from "../../clients/agentClient";
import { claimAnonymousChats, createChatHistoryStore, getChatOwner, identifyChatOwner } from "../../chatOwner";
import { getMcpServers } from "../../config/mcpServers";
import { validateChatPostBody } from "./validateChatPostBody";

const FALLBACK_CHAT_NAME = "New chat";
const IS_DEV = process.env.NODE_ENV === "dev";

/** How the agent's answer is delivered: all at once as JSON, or streamed as server-sent events. */
type ChatMode = "whole" | "stream";

/**
 * Starts a server-sent events response on first use. Until then nothing has been sent, so errors can still be
 * reported with a proper HTTP status.
 */
const createEventStream = (res: Response) => ({
	get started() {
		return res.headersSent;
	},
	send(event: string, data: unknown) {
		if (res.destroyed || res.writableEnded) {
			return;
		}
		if (!res.headersSent) {
			res.status(200);
			res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
			res.setHeader("Cache-Control", "no-cache, no-transform");
			// Stop NGINX from buffering the stream.
			res.setHeader("X-Accel-Buffering", "no");
			res.flushHeaders();
		}
		res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
	},
});

export class ChatController extends BaseController {
	private readonly agentClient: AgentClient;

	constructor(baseUrl: string, agentClient: AgentClient) {
		super(baseUrl);
		this.agentClient = agentClient;
	}

	setupRoutes = (app: Express) => {
		app.post(this.baseUrl, identifyChatOwner, claimAnonymousChats(this), (req, res) =>
			this.handleChat(req, res, "whole"),
		);
		app.post(`${this.baseUrl}/stream`, identifyChatOwner, claimAnonymousChats(this), (req, res) =>
			this.handleChat(req, res, "stream"),
		);
	};

	private handleChat = async (req: Request, res: Response, mode: ChatMode) => {
		// Streaming clients cancel by disconnecting. A cancelled request stops the agent (and so the model) and saves
		// nothing. Listen from the start so a cancel during the steps before the run is caught too.
		const abortController = new AbortController();
		if (mode === "stream") {
			res.on("close", () => {
				if (!res.writableFinished) {
					abortController.abort();
				}
			});
		}
		const isCancelled = () => abortController.signal.aborted;

		const validationResult = validateChatPostBody(req.body);
		if (validationResult.ok === false) {
			return res.status(400).json({
				ok: false,
				error: validationResult.error,
			});
		}

		const { prompt, chatId, model, images } = validationResult.value;
		const chatHistoryStore = createChatHistoryStore(getChatOwner(res), this);

		const availableModels = await measure("Agent list models", () => this.agentClient.listModels());
		if (availableModels.ok === false) {
			return res.status(availableModels.status).json({
				ok: false,
				error: availableModels.error,
			});
		}

		if (!availableModels.data.models.includes(model)) {
			return res.status(400).json({
				ok: false,
				error: "Error, selected model is not available.",
				model,
				availableModels: availableModels.data.models,
			});
		}

		const activeChatHistory = await chatHistoryStore.get(chatId);
		const savedChatId = activeChatHistory?.id ?? randomUUID();

		// The chat's earlier images go back to the model with the messages they came with.
		const earlierImageIds = imageIdsIn(activeChatHistory?.messages ?? []);
		const earlierImages =
			earlierImageIds.length > 0
				? await measure("Get chat images", () => chatHistoryStore.getImages(savedChatId, earlierImageIds))
				: {};

		// Name new chats concurrently with the agent run. The client never rejects, so this cannot go unhandled. A
		// message of images alone has nothing to name the chat after.
		const chatNamePromise =
			activeChatHistory || !prompt
				? undefined
				: measure("Agent generate chat name", () => this.agentClient.title({ model, prompt }));

		const runRequest = {
			model,
			messages: [
				...withImageData(activeChatHistory?.messages ?? [], earlierImages),
				{ role: "user" as const, content: prompt, ...(images.length > 0 ? { images } : {}) },
			],
			mcpServers: getMcpServers(),
			// How full the chat was after its last reply, as the model counted it.
			...(activeChatHistory?.contextUsage ? { contextUsage: activeChatHistory.contextUsage } : {}),
		};

		if (isCancelled()) {
			return undefined;
		}

		const events = createEventStream(res);

		// Streaming clients get the new chat's name as soon as it is ready, so they can show it while the answer is
		// still being written. It is only sent if it succeeds; `done` always carries the name the chat is saved under.
		if (mode === "stream" && chatNamePromise !== undefined) {
			void chatNamePromise.then((title) => {
				if (title.ok && !isCancelled()) {
					events.send("name", { name: title.data.title });
				}
			});
		}

		const run = await measure("Agent run", () =>
			mode === "stream"
				? this.agentClient.runStream(runRequest, {
						onEvent: (event: AgentRunProgressEvent) => events.send(event.type, event),
						signal: abortController.signal,
					})
				: this.agentClient.run(runRequest),
		);

		if (isCancelled()) {
			return undefined;
		}

		if (run.ok === false) {
			if (events.started) {
				events.send("error", { ok: false, error: run.error });
				return res.end();
			}
			return res.status(run.status).json({
				ok: false,
				error: run.error,
			});
		}

		let chatName = activeChatHistory?.name;
		if (chatName === undefined) {
			const title = await chatNamePromise;
			chatName = title?.ok ? title.data.title : FALLBACK_CHAT_NAME;
		}

		// The run may have finished just as the client cancelled (e.g. while the title was still being generated).
		if (isCancelled()) {
			return undefined;
		}

		// The images are kept apart from the chat, which refers to them by id.
		const transcript = withImageIds(run.data.messages);
		const newImages = Object.fromEntries(
			Object.entries(transcript.images).filter(([imageId]) => !(imageId in earlierImages)),
		);
		if (Object.keys(newImages).length > 0) {
			await measure("Save chat images", () => chatHistoryStore.saveImages(savedChatId, newImages));
		}

		// The chat filled the model's context window, so the agent answered from a summary of its earlier messages. The
		// chat goes on from the summary; the messages it replaced are archived first, so none is ever lost.
		const compression =
			run.data.compression && activeChatHistory
				? { compressedAt: new Date().toISOString(), summary: run.data.compression.summary }
				: undefined;
		if (compression && activeChatHistory) {
			await measure("Archive compressed chat messages", () =>
				chatHistoryStore.archive(savedChatId, { ...compression, messages: activeChatHistory.messages }),
			);
		}

		const { contextUsage } = run.data;
		const chatHistory = {
			id: savedChatId,
			name: chatName,
			messages: transcript.messages,
			...(contextUsage ? { contextUsage } : {}),
		};

		await chatHistoryStore.save(chatHistory);

		const result = {
			ok: true,
			response: run.data.response,
			chatId: chatHistory.id,
			name: chatName,
			// The UI marks where the chat was compressed.
			...(compression ? { compression } : {}),
			// The UI shows how full the context window is, and warns before the chat is compressed.
			...(contextUsage ? { contextUsage } : {}),
			// For debugging only. Allowlist dev so any other/unset NODE_ENV (prod, staging) never exposes it.
			...(IS_DEV ? { chatHistory } : {}),
		};

		if (mode === "stream") {
			events.send("done", result);
			return res.end();
		}
		return res.json(result);
	};
}
