import { createHash } from "node:crypto";
import type { Message as AgentMessage } from "@AgentContracts";
import type { Message } from "@Shared/types/mcp/message";

/** The most images one message may carry. */
export const MAX_IMAGES_PER_MESSAGE = 4;

/** The largest image accepted, in bytes (before base64 encoding). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export type ImageType = "image/jpeg" | "image/png";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** An image's id: a hash of its data, so the same image always gets the same id. */
export const imageIdOf = (data: string): string => createHash("sha256").update(data).digest("hex");

export const isImageId = (value: string): boolean => /^[0-9a-f]{64}$/.test(value);

/** What kind of image some bytes are, from their first few bytes. Only the formats every vision model reads. */
export const detectImageType = (bytes: Uint8Array): ImageType | undefined => {
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return "image/jpeg";
	}
	if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
		return "image/png";
	}
	return undefined;
};

/** Why a base64 string is not an image the chat accepts, or undefined if it is one. */
export const checkImage = (data: unknown): string | undefined => {
	if (typeof data !== "string" || data.length === 0 || data.length % 4 !== 0 || !BASE64.test(data)) {
		return "must be a base64-encoded image.";
	}
	// Each 4 characters of base64 hold 3 bytes.
	if ((data.length / 4) * 3 > MAX_IMAGE_BYTES + 2) {
		return `must be no larger than ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`;
	}
	if (!detectImageType(Buffer.from(data.slice(0, 16), "base64"))) {
		return "must be a JPEG or PNG image.";
	}
	return undefined;
};

/** The ids of every image a conversation refers to, each once. */
export const imageIdsIn = (messages: Message[]): string[] => [
	...new Set(messages.flatMap((message) => (message.role === "user" ? (message.imageIds ?? []) : []))),
];

/**
 * A saved conversation as the agent takes it: each message's image ids swapped for the images themselves. An image
 * that is no longer there is left out.
 */
export const withImageData = (messages: Message[], images: Record<string, string>): AgentMessage[] =>
	messages.map((message) => {
		if (message.role !== "user" || message.imageIds === undefined) {
			return message;
		}
		const { imageIds, ...rest } = message;
		const data = imageIds.map((imageId) => images[imageId]).filter((image) => image !== undefined);
		return data.length > 0 ? { ...rest, images: data } : rest;
	});

/**
 * A conversation from the agent as it is saved: each message's images swapped for their ids. Returns the images
 * too, by id, to be saved apart from the conversation.
 */
export const withImageIds = (messages: AgentMessage[]): { messages: Message[]; images: Record<string, string> } => {
	const images: Record<string, string> = {};
	const saved = messages.map((message): Message => {
		if (message.role !== "user" || message.images === undefined) {
			return message;
		}
		const { images: data, ...rest } = message;
		if (data.length === 0) {
			return rest;
		}
		const imageIds = data.map((image) => {
			const imageId = imageIdOf(image);
			images[imageId] = image;
			return imageId;
		});
		return { ...rest, imageIds };
	});
	return { messages: saved, images };
};
