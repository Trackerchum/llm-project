import { Request } from "express";

/** The value of the request's cookie called `name`, if it sent one. */
export const readCookie = (req: Request, name: string): string | undefined => {
	for (const part of (req.headers.cookie ?? "").split(";")) {
		const separator = part.indexOf("=");
		if (separator !== -1 && part.slice(0, separator).trim() === name) {
			return part.slice(separator + 1).trim();
		}
	}
	return undefined;
};
