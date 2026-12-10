import { describe, expect, it } from "vitest";
import { tracedBundleOptions } from "./bundling";

describe("tracedBundleOptions", () => {
	const { external, noExternal } = tracedBundleOptions();
	const isExternal = (path: string) => external.some((pattern) => pattern.test(path));
	const isBundled = (path: string) => noExternal.some((pattern) => pattern.test(path));

	it.each(["express", "mongodb", "redis", "mongodb/lib/bson"])("leaves %s out of the bundle", (path) => {
		expect(isExternal(path)).toBe(true);
		expect(isBundled(path)).toBe(false);
	});

	it.each([
		"dotenv",
		"jsonwebtoken",
		"express-rate-limit",
		"@redis/client",
		"@untitled-llm-project/telemetry",
		"./x",
	])("bundles %s", (path) => {
		expect(isExternal(path)).toBe(false);
		expect(isBundled(path)).toBe(true);
	});
});
