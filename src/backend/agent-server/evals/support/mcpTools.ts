import { McpToolbox } from "../../src/harness/mcpToolbox";
import { MCPListTool } from "../../src/mcp";

const localeAndTimezone = {
	type: "object",
	properties: {
		locale: { type: "string", description: "Optional BCP 47 locale, for example en-US or fr-FR." },
		timezone: {
			type: "string",
			description: "Optional IANA timezone, for example UTC or America/New_York. Defaults to UTC.",
		},
	},
};

const count = (what: string) => ({
	type: "object",
	properties: {
		count: {
			type: ["integer", "string"],
			description: `Optional number of ${what} to generate. Accepts numbers or numeric strings. Defaults to 1, max 100.`,
		},
	},
});

/**
 * The tools the MCP server (src/backend/mcp-server/src/mcp/tools) offers, as the agent lists them. Copied rather than
 * imported, so the agent server stays independent of the MCP server: update this when its tools change.
 */
const mcpTools: MCPListTool[] = [
	{
		name: "getDate",
		description: "Gets the current date for a given locale and timezone (defaults to UTC).",
		inputSchema: localeAndTimezone,
	},
	{
		name: "getTime",
		description: "Gets the current time for a given locale and timezone (defaults to UTC).",
		inputSchema: localeAndTimezone,
	},
	{
		name: "generateUUID",
		description: "Generates one or more RFC 4122 UUID v4 values (also known as GUIDs).",
		inputSchema: count("UUIDs/GUIDs"),
	},
	{
		name: "generateGUID",
		description: "Generates one or more RFC 4122 UUID v4 values using the GUID alias.",
		inputSchema: count("GUIDs"),
	},
	{
		name: "generateHash",
		description: "Generates a hash from the provided input text using a selected algorithm.",
		inputSchema: {
			type: "object",
			properties: {
				input: { type: "string", description: "The input text to hash." },
				algorithm: {
					type: "string",
					enum: ["sha256", "sha384", "sha512", "md5"],
					description: "Optional hashing algorithm. Defaults to sha256.",
				},
				outputEncoding: {
					type: "string",
					enum: ["hex", "base64"],
					description: "Optional output encoding. Defaults to hex.",
				},
			},
			required: ["input"],
		},
	},
	{
		name: "generateRandomNumber",
		description: "Generates a random integer between min and max (inclusive).",
		inputSchema: {
			type: "object",
			properties: {
				min: {
					type: ["integer", "string"],
					description:
						"Optional minimum value (inclusive). Accepts numbers or numeric strings. Defaults to 0.",
				},
				max: {
					type: ["integer", "string"],
					description:
						"Optional maximum value (inclusive). Accepts numbers or numeric strings. Defaults to 100.",
				},
			},
		},
	},
];

/**
 * Fixed results, so a scorer can check that the answer uses what the tool returned. They are deliberately unusual
 * values a model could not produce from memory.
 */
const TOOL_RESULTS: Record<string, string> = {
	getDate: "Wednesday, 9 December 2026",
	getTime: "14:37:52",
	generateUUID: "3f2a9c4e-7b1d-4e8a-9c0f-5d6e7a8b9c01",
	generateGUID: "3f2a9c4e-7b1d-4e8a-9c0f-5d6e7a8b9c01",
	generateHash: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
	generateRandomNumber: "73",
};

type RecordedCall = { name: string; args: Record<string, unknown> };

/** A toolbox with the MCP server's tools that returns `TOOL_RESULTS` and records every call. */
const createFakeToolbox = (): McpToolbox & { calls: RecordedCall[] } => {
	const calls: RecordedCall[] = [];
	return {
		tools: mcpTools,
		calls,
		callTool: async (name, args) => {
			calls.push({ name, args });
			const content = TOOL_RESULTS[name];
			return content === undefined ? { ok: false, content: `Unknown tool ${name}` } : { ok: true, content };
		},
		close: async () => {},
	};
};

export { mcpTools, createFakeToolbox, TOOL_RESULTS, type RecordedCall };
