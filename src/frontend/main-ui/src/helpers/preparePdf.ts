import { checkFileSize, PreparedImage } from "./prepareImage";

export type PreparedPdf = {
	/** The pages rendered, from the first, as images to send. */
	pages: PreparedImage[];
	/** How many pages the PDF has, which may be more than were rendered. */
	pageCount: number;
};

export const isPdf = (file: File): boolean => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/**
 * Renders the first `maxPages` pages of a PDF as JPEGs, each scaled to `maxDimension` on its longer side, so a
 * vision model can read them like any other image. Models can't read PDFs themselves.
 *
 * PDF.js is large, so it is only loaded the first time a PDF is attached.
 */
export const preparePdf = async (file: File, maxPages: number): Promise<PreparedPdf> => {
	checkFileSize(file, "PDF");
	const { renderPdfPages } = await import("./renderPdfPages");
	return renderPdfPages(file, maxPages);
};
