import { Express } from "express";
import { BaseController } from "@Shared/controllers/BaseController";
import { measure } from "@Shared/logging";
import { detectImageType, isImageId } from "../../chatImages";
import { claimAnonymousChats, createChatHistoryStore, getChatOwner, identifyChatOwner } from "../../chatOwner";

export class ChatHistoryController extends BaseController {
	setupRoutes = (app: Express) => {
		app.get(`${this.baseUrl}/histories`, identifyChatOwner, claimAnonymousChats(this), async (_req, res) => {
			const owner = getChatOwner(res);
			const chatHistoryStore = createChatHistoryStore(owner, this);

			try {
				const chatHistories = await measure("getChatHistories", () => chatHistoryStore.list(), {
					owner: owner.kind,
				});
				// The messages of chats compressed to fit the model's context window are kept apart from them; the UI
				// shows them before the chat's own.
				const archives = await measure(
					"getChatArchives",
					() => chatHistoryStore.getArchives(chatHistories.map((chat) => chat.id)),
					{ owner: owner.kind },
				);
				return res.json({
					ok: true,
					anonymous: owner.kind === "anonymous",
					...(owner.kind === "user" ? { userId: owner.userId } : {}),
					chatHistories: chatHistories.map((chat) =>
						archives[chat.id] ? { ...chat, archived: archives[chat.id] } : chat,
					),
				});
			} catch (error) {
				return res.status(500).json({
					ok: false,
					error: `Error fetching chat histories: ${error}`,
				});
			}
		});

		// An image attached to a message of one of the owner's chats. Image ids are hashes of the image, so a response
		// never changes and the browser may keep it.
		app.get(
			`${this.baseUrl}/:chatId/images/:imageId`,
			identifyChatOwner,
			claimAnonymousChats(this),
			async (req, res) => {
				const owner = getChatOwner(res);
				const chatHistoryStore = createChatHistoryStore(owner, this);
				const chatId = `${req.params.chatId ?? ""}`;
				const imageId = `${req.params.imageId ?? ""}`;
				if (!chatId || !isImageId(imageId)) {
					return res.status(404).json({ ok: false, error: "Image not found." });
				}

				try {
					const images = await measure("getChatImage", () => chatHistoryStore.getImages(chatId, [imageId]), {
						owner: owner.kind,
					});
					const data = images[imageId];
					const bytes = data === undefined ? undefined : Buffer.from(data, "base64");
					const type = bytes && detectImageType(bytes);
					if (!bytes || !type) {
						return res.status(404).json({ ok: false, error: "Image not found." });
					}
					res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
					res.setHeader("X-Content-Type-Options", "nosniff");
					// Whose image it is depends on these as well as the URL.
					res.setHeader("Vary", "X-Access-Token, Cookie");
					return res.type(type).send(bytes);
				} catch (error) {
					return res.status(500).json({ ok: false, error: `Error fetching image: ${error}` });
				}
			},
		);

		app.delete(`${this.baseUrl}/:chatId`, identifyChatOwner, claimAnonymousChats(this), async (req, res) => {
			const owner = getChatOwner(res);
			const chatHistoryStore = createChatHistoryStore(owner, this);

			const chatId = `${req.params.chatId ?? ""}`.trim();
			if (!chatId) {
				return res.status(400).json({
					ok: false,
					error: "Chat id is required.",
				});
			}

			try {
				await measure("deleteChatHistory", () => chatHistoryStore.delete(chatId), { owner: owner.kind });
				return res.json({ ok: true, chatId });
			} catch (error) {
				return res.status(500).json({
					ok: false,
					error: `Error deleting chat history: ${error}`,
				});
			}
		});
	};
}
