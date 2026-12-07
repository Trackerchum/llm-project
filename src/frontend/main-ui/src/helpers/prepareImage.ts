/** The most images one message may carry. Matches the server's limit. */
export const maxImagesPerMessage = 4;

/**
 * Images are scaled down to fit this many pixels on their longer side. Plenty for a model to read text in a
 * screenshot, and it keeps uploads small: vision models scale larger images down anyway.
 */
const maxDimension = 1536;

const jpegQuality = 0.9;

export type PreparedImage = {
	/** The image as the server takes it: base64-encoded JPEG, without a `data:` prefix. */
	data: string;
	/** The same image as a data URL, to show it. */
	url: string;
};

const loadImage = (file: Blob): Promise<HTMLImageElement> =>
	new Promise((resolve, reject) => {
		const objectUrl = URL.createObjectURL(file);
		const image = new Image();
		image.onload = () => {
			URL.revokeObjectURL(objectUrl);
			resolve(image);
		};
		image.onerror = () => {
			URL.revokeObjectURL(objectUrl);
			reject(new Error("The file isn't an image this browser can open."));
		};
		image.src = objectUrl;
	});

/**
 * Turns any image the browser can open (PNG, JPEG, WebP, GIF, HEIC in Safari, ...) into a JPEG no larger than
 * `maxDimension` on either side, which every vision model reads. Transparent areas become white.
 */
export const prepareImage = async (file: Blob): Promise<PreparedImage> => {
	const image = await loadImage(file);
	const width = image.naturalWidth;
	const height = image.naturalHeight;
	if (!width || !height) {
		throw new Error("The image is empty.");
	}

	const scale = Math.min(1, maxDimension / Math.max(width, height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext("2d");
	if (!context) {
		throw new Error("This browser can't process images.");
	}
	context.fillStyle = "white";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(image, 0, 0, canvas.width, canvas.height);

	const url = canvas.toDataURL("image/jpeg", jpegQuality);
	return { url, data: url.slice(url.indexOf(",") + 1) };
};
