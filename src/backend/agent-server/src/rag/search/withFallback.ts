import { measure } from "../../telemetry";
import { SearchProvider } from "../types";

/**
 * Tries each provider in turn and returns the first non-empty result. Throws only if every provider failed; if they
 * all worked but found nothing, returns [].
 */
const withFallback = (providers: SearchProvider[]): SearchProvider => ({
	name: providers.map((provider) => provider.name).join("+"),
	search: async (query, options) => {
		let lastError: unknown;
		let anySucceeded = false;
		for (const provider of providers) {
			options.signal?.throwIfAborted();
			try {
				const results = await measure(`Web search (${provider.name})`, () => provider.search(query, options), {
					result_limit: options.limit,
				});
				anySucceeded = true;
				if (results.length) {
					return results;
				}
			} catch (error) {
				lastError = error;
			}
		}
		if (!anySucceeded && lastError) {
			throw lastError;
		}
		return [];
	},
});

export { withFallback };
