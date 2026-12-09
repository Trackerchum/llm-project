import { describe, expect, it } from "vitest";
import { buildToolRouting } from "./toolRouting";

describe("buildToolRouting", () => {
	it("keeps tool names unchanged when they are unique", () => {
		const routing = buildToolRouting([
			{ serverName: "one", tools: [{ name: "a" }] },
			{ serverName: "two", tools: [{ name: "b" }] },
		]);

		expect(routing.tools.map((tool) => tool.name)).toEqual(["a", "b"]);
		expect(routing.resolve("a")).toEqual({ serverName: "one", toolName: "a" });
		expect(routing.resolve("b")).toEqual({ serverName: "two", toolName: "b" });
	});

	it("prefixes colliding names with the server name", () => {
		const routing = buildToolRouting([
			{ serverName: "one", tools: [{ name: "search" }, { name: "only-one" }] },
			{ serverName: "my server", tools: [{ name: "search", description: "d" }] },
		]);

		expect(routing.tools.map((tool) => tool.name)).toEqual(["one__search", "only-one", "my_server__search"]);
		expect(routing.resolve("my_server__search")).toEqual({ serverName: "my server", toolName: "search" });
		expect(routing.resolve("search")).toBeUndefined();
		expect(routing.tools[2].description).toBe("d");
	});

	it("handles no servers", () => {
		const routing = buildToolRouting([]);
		expect(routing.tools).toEqual([]);
		expect(routing.resolve("x")).toBeUndefined();
	});
});
