import { describe, expect, it } from "vitest";
import {
	checkImage,
	detectImageType,
	imageIdOf,
	imageIdsIn,
	isImageId,
	withImageData,
	withImageIds,
} from "./chatImages";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString("base64");

describe("chatImages", () => {
	it("recognises JPEG and PNG images only", () => {
		expect(detectImageType(Buffer.from(png, "base64"))).toBe("image/png");
		expect(detectImageType(Buffer.from(jpeg, "base64"))).toBe("image/jpeg");
		expect(detectImageType(Buffer.from("GIF89a"))).toBeUndefined();
	});

	it("accepts base64 JPEG and PNG images and says what is wrong with anything else", () => {
		expect(checkImage(png)).toBeUndefined();
		expect(checkImage(jpeg)).toBeUndefined();
		expect(checkImage(42)).toBe("must be a base64-encoded image.");
		expect(checkImage(`data:image/png;base64,${png}`)).toBe("must be a base64-encoded image.");
		expect(checkImage(Buffer.from("GIF89a-image").toString("base64"))).toBe("must be a JPEG or PNG image.");
		// Just over 4 MB once decoded, and still valid base64 (a multiple of 4 characters).
		const tooLarge = png + "A".repeat(5592412 - png.length);
		expect(checkImage(tooLarge)).toBe("must be no larger than 4 MB.");
	});

	it("gives an image the same id every time, and only accepts ids of that shape", () => {
		expect(imageIdOf(png)).toBe(imageIdOf(png));
		expect(imageIdOf(png)).not.toBe(imageIdOf(jpeg));
		expect(isImageId(imageIdOf(png))).toBe(true);
		expect(isImageId("../../etc")).toBe(false);
	});

	it("swaps images for ids to save a conversation, and back again for the agent", () => {
		const fromAgent = [
			{ role: "system" as const, content: "sys" },
			{ role: "user" as const, content: "add these up", images: [png, jpeg] },
			{ role: "assistant" as const, content: "10" },
			{ role: "user" as const, content: "thanks", images: [] },
		];

		const saved = withImageIds(fromAgent);

		expect(saved.messages).toEqual([
			fromAgent[0],
			{ role: "user", content: "add these up", imageIds: [imageIdOf(png), imageIdOf(jpeg)] },
			fromAgent[2],
			{ role: "user", content: "thanks" },
		]);
		expect(saved.images).toEqual({ [imageIdOf(png)]: png, [imageIdOf(jpeg)]: jpeg });
		expect(imageIdsIn(saved.messages)).toEqual([imageIdOf(png), imageIdOf(jpeg)]);

		// An image that has gone is left out.
		expect(withImageData(saved.messages, { [imageIdOf(png)]: png })[1]).toEqual({
			role: "user",
			content: "add these up",
			images: [png],
		});
		expect(withImageData(saved.messages, saved.images)).toEqual([
			fromAgent[0],
			fromAgent[1],
			fromAgent[2],
			{ role: "user", content: "thanks" },
		]);
		expect(withImageData(saved.messages, {})[1]).toEqual({ role: "user", content: "add these up" });
	});
});
