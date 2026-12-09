import { expect, test } from "vitest";
import { checkFileSize, formatBytes, maxAttachmentFileBytes } from "./prepareImage";
import { isPdf, preparePdf } from "./preparePdf";

const fileOfSize = (bytes: number, name: string, type: string) => {
	const file = new File(["x"], name, { type });
	Object.defineProperty(file, "size", { value: bytes });
	return file;
};

test("formats sizes for people", () => {
	expect(formatBytes(300)).toBe("1 KB");
	expect(formatBytes(820 * 1024)).toBe("820 KB");
	expect(formatBytes(4 * 1024 * 1024)).toBe("4.0 MB");
	expect(formatBytes(62.4 * 1024 * 1024)).toBe("62 MB");
});

test("turns down files too large to attach, saying how large they are and what the limit is", () => {
	expect(() => checkFileSize(fileOfSize(maxAttachmentFileBytes, "ok.png", "image/png"), "image")).not.toThrow();
	expect(() => checkFileSize(fileOfSize(62 * 1024 * 1024, "huge.png", "image/png"), "image")).toThrow(
		"The image is too large (62 MB). The limit is 50 MB.",
	);
});

test("recognises PDFs by type or, failing that, by name", () => {
	expect(isPdf(new File([""], "a.pdf", { type: "application/pdf" }))).toBe(true);
	expect(isPdf(new File([""], "Scan.PDF", { type: "" }))).toBe(true);
	expect(isPdf(new File([""], "a.png", { type: "image/png" }))).toBe(false);
});

test("turns down a PDF too large to open before loading PDF.js", async () => {
	await expect(preparePdf(fileOfSize(80 * 1024 * 1024, "big.pdf", "application/pdf"), 4)).rejects.toThrow(
		"The PDF is too large (80 MB). The limit is 50 MB.",
	);
});
