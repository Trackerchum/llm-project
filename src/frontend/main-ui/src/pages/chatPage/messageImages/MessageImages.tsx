import { useEffect, useState } from "react";
import Icon from "../../../components/icon";
import { ChatClient } from "../../../fetch";
import { MessageImage } from "../../../types/chat";
import "./MessageImages.scss";

const chatClient = new ChatClient();

/**
 * Saved images, as object URLs, by chat and image id. An image never changes (its id is a hash of it), so each is
 * fetched once per page load. A failed fetch is forgotten, so it is tried again next time.
 */
const savedImages = new Map<string, Promise<string>>();

const loadSavedImage = (chatId: string, imageId: string): Promise<string> => {
	const key = `${chatId}/${imageId}`;
	let image = savedImages.get(key);
	if (!image) {
		image = chatClient.getChatImage(chatId, imageId).then((response) => {
			if (response.isError || !(response.data instanceof Blob)) {
				throw new Error("The image could not be loaded.");
			}
			return URL.createObjectURL(response.data);
		});
		image.catch(() => savedImages.delete(key));
		savedImages.set(key, image);
	}
	return image;
};

type SavedImageState = { status: "loading" } | { status: "loaded"; url: string } | { status: "failed" };

const SavedImage = ({ chatId, imageId, alt }: { chatId: string; imageId: string; alt: string }) => {
	const [state, setState] = useState<SavedImageState>({ status: "loading" });

	useEffect(() => {
		let isCurrent = true;
		setState({ status: "loading" });
		loadSavedImage(chatId, imageId).then(
			(url) => isCurrent && setState({ status: "loaded", url }),
			() => isCurrent && setState({ status: "failed" }),
		);
		return () => {
			isCurrent = false;
		};
	}, [chatId, imageId]);

	if (state.status === "loaded") {
		return <img className="messageImages__image" src={state.url} alt={alt} />;
	}
	return (
		<span
			className={`messageImages__placeholder messageImages__placeholder--${state.status}`}
			role="img"
			aria-label={state.status === "failed" ? `${alt} (could not be loaded)` : `${alt} (loading)`}
		>
			<Icon name="image" size={1.5} />
		</span>
	);
};

interface Props {
	/** The chat the message belongs to, to fetch its saved images. */
	readonly chatId: string;
	readonly images: MessageImage[];
}

/** The images attached to a message. */
const MessageImages = ({ chatId, images }: Props) => (
	<ul className="messageImages" aria-label={images.length === 1 ? "Attached image" : "Attached images"}>
		{images.map((image, n) => {
			const alt = `Attachment ${n + 1} of ${images.length}`;
			return (
				// Images are never reordered, so the index is a stable key.
				<li key={n} className="messageImages__item">
					{image.kind === "local" ? (
						<img className="messageImages__image" src={image.url} alt={alt} />
					) : (
						<SavedImage chatId={chatId} imageId={image.imageId} alt={alt} />
					)}
				</li>
			);
		})}
	</ul>
);

export default MessageImages;
