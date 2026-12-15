import { randomUUID } from "node:crypto";
import { description } from "./description";
import { GenerateUUIDArgs } from "./GenerateUUIDArgs";
import { inputSchema } from "./inputSchema";
import { Tool } from "@Shared/types/mcp";

const DEFAULT_COUNT = 1;
const MAX_COUNT = 100;

const getSafeCount = (count?: number | string): number => {
	const normalizedInput = typeof count === "string" ? Number(count.trim()) : count;

	if (!Number.isFinite(normalizedInput)) {
		return DEFAULT_COUNT;
	}

	const normalizedCount = Math.floor(normalizedInput);

	if (normalizedCount < 1) {
		return DEFAULT_COUNT;
	}

	if (normalizedCount > MAX_COUNT) {
		return MAX_COUNT;
	}

	return normalizedCount;
};

/** A tool that generates UUID v4 values. generateGUID is the same tool under another name. */
const createUUIDTool = (
	name: string,
	toolDescription: string,
	toolInputSchema: Tool["config"]["inputSchema"],
): Tool => ({
	name,
	method: name,
	config: {
		description: toolDescription,
		inputSchema: toolInputSchema,
	},
	cb: async (args: GenerateUUIDArgs) => {
		const count = getSafeCount(args.count);
		const uuids = Array.from({ length: count }, () => randomUUID());

		return {
			content: [
				{
					type: "text",
					text: uuids.join("\n"),
				},
			],
		};
	},
});

const generateUUID = createUUIDTool("generateUUID", description, inputSchema);

export { createUUIDTool, generateUUID };
