interface ChatPostBody {
	/** May be empty if the message has images. */
	prompt: string;
	chatId: string;
	model: string;
	/** Base64-encoded JPEG or PNG images sent with the prompt. */
	images: string[];
}

export { type ChatPostBody };
