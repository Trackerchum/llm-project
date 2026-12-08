/** The most images one message may carry (a PDF's pages each count as one). Matches the server's limit. */
export const maxImagesPerMessage = 4;

/** The largest image the server takes, in bytes once decoded. Matches the server's limit. */
export const maxImageBytes = 4 * 1024 * 1024;

/**
 * The largest file (image or PDF) the browser will try to open. Images and pages are scaled down before they are
 * sent, so this only guards against files too large to open quickly.
 */
export const maxAttachmentFileBytes = 50 * 1024 * 1024;

/**
 * Images are scaled down to fit this many pixels on their longer side. Plenty for a model to read text in a
 * screenshot, and it keeps uploads small: vision models scale larger images down anyway.
 */
export const maxDimension = 1536;

const jpegQuality = 0.9;

export type PreparedImage = {
	/** The image as the server takes it: base64-encoded JPEG, without a `data:` prefix. */
	data: string;
	/** The same image as a data URL, to show it. */
	url: string;
};

/** A size in bytes, for people: "820 KB", "12.5 MB". */
export const formatBytes = (bytes: number): string => {
	if (bytes < 1024 * 1024) {
		return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	}
	const megabytes = bytes / (1024 * 1024);
	return `${megabytes < 10 ? megabytes.toFixed(1) : Math.round(megabytes)} MB`;
};

/** Throws, saying so, if a file is too large to attach. `kind` names it in the message: "image" or "PDF". */
export const checkFileSize = (file: Blob, kind: string) => {
	if (file.size > maxAttachmentFileBytes) {
		throw new Error(
			`The ${kind} is too large (${formatBytes(file.size)}). The limit is ${formatBytes(maxAttachmentFileBytes)}.`,
		);
	}
};

/** How large some base64 data is once decoded, in bytes. */
const decodedSize = (base64: string) => Math.floor((base64.length * 3) / 4);

/** A canvas of `width` × `height`, scaled down to fit `maxDimension` if larger, filled white. */
export const createCanvas = (width: number, height: number) => {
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
	return { canvas, context };
};

/** What's drawn on a canvas, as a JPEG the server takes. Throws if it is still too large to send. */
export const canvasToImage = (canvas: HTMLCanvasElement): PreparedImage => {
	const url = canvas.toDataURL("image/jpeg", jpegQuality);
	const data = url.slice(url.indexOf(",") + 1);
	if (decodedSize(data) > maxImageBytes) {
		throw new Error(`It is larger than ${formatBytes(maxImageBytes)} even after scaling down.`);
	}
	return { url, data };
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
	checkFileSize(file, "image");
	const image = await loadImage(file);
	const width = image.naturalWidth;
	const height = image.naturalHeight;
	if (!width || !height) {
		throw new Error("The image is empty.");
	}

	const { canvas, context } = createCanvas(width, height);
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return canvasToImage(canvas);
};
