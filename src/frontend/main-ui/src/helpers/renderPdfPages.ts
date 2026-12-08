// Loaded on demand by preparePdf: PDF.js is large, and Jest can't load its ES modules.
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { canvasToImage, createCanvas, maxDimension } from "./prepareImage";
import type { PreparedPdf } from "./preparePdf";

// PDF.js parses PDFs in a web worker. Webpack copies the worker file into the build and gives its URL.
GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

const describeError = (error: unknown): Error => {
	const name = error instanceof Error ? error.name : "";
	if (name === "PasswordException") {
		return new Error("The PDF is password-protected. Remove the password and try again.");
	}
	if (name === "InvalidPDFException") {
		return new Error("The file isn't a PDF this browser can open.");
	}
	return error instanceof Error ? error : new Error(String(error));
};

export const renderPdfPages = async (file: File, maxPages: number): Promise<PreparedPdf> => {
	const loadingTask = getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
	let pdf;
	try {
		pdf = await loadingTask.promise;
	} catch (error) {
		void loadingTask.destroy();
		throw describeError(error);
	}

	try {
		if (pdf.numPages === 0) {
			throw new Error("The PDF has no pages.");
		}
		const pages = [];
		for (let number = 1; number <= Math.min(pdf.numPages, maxPages); number++) {
			const page = await pdf.getPage(number);
			try {
				const { width, height } = page.getViewport({ scale: 1 });
				// Pages are usually smaller than an image at their natural size (72 dpi), so this scales them up.
				const viewport = page.getViewport({ scale: maxDimension / Math.max(width, height) });
				const { canvas, context } = createCanvas(viewport.width, viewport.height);
				await page.render({ canvas, canvasContext: context, viewport }).promise;
				try {
					pages.push(canvasToImage(canvas));
				} catch (error) {
					throw new Error(`Page ${number}: ${(error as Error).message}`);
				}
			} finally {
				page.cleanup();
			}
		}
		return { pages, pageCount: pdf.numPages };
	} finally {
		// Frees the document and stops its worker.
		void loadingTask.destroy();
	}
};
