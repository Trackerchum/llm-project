import { DateTimeArgs } from "./DateTimeArgs";
import { inputSchema } from "./inputSchema";
import { Tool } from "@Shared/types/mcp";

const DEFAULT_TIMEZONE = "UTC";
const DEFAULT_LOCALE = "en-US";

const getSafeLocale = (locale?: string): string => {
	if (!locale) {
		return DEFAULT_LOCALE;
	}

	try {
		return Intl.getCanonicalLocales(locale)[0] ?? DEFAULT_LOCALE;
	} catch {
		return DEFAULT_LOCALE;
	}
};

const getSafeTimeZone = (timezone?: string): string => {
	if (!timezone) {
		return DEFAULT_TIMEZONE;
	}

	try {
		new Intl.DateTimeFormat("en-US", { timeZone: timezone });
		return timezone;
	} catch {
		return DEFAULT_TIMEZONE;
	}
};

/** A tool that returns the current date and/or time, formatted with `style` in the locale and timezone asked for. */
const createDateTimeTool = (
	name: string,
	description: string,
	style: Pick<Intl.DateTimeFormatOptions, "dateStyle" | "timeStyle">,
): Tool => ({
	name,
	method: name,
	config: {
		description,
		inputSchema,
	},
	cb: async (args: DateTimeArgs) => {
		const locale = getSafeLocale(args.locale);
		const timezone = getSafeTimeZone(args.timezone);

		const formatted = new Intl.DateTimeFormat(locale, {
			...style,
			timeZone: timezone,
		}).format(new Date());

		return {
			content: [
				{
					type: "text",
					text: formatted,
				},
			],
		};
	},
});

export { createDateTimeTool };
