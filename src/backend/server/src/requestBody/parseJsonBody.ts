import express, { RequestHandler } from "express";

/**
 * The largest request body accepted. Chat messages can carry images (MAX_IMAGES_PER_MESSAGE of up to MAX_IMAGE_BYTES
 * each), base64-encoded, which makes them a third larger. Keep NGINX's `client_max_body_size` for the chat routes in
 * step.
 */
export const MAX_BODY_BYTES = 25 * 1024 * 1024;

type BodyParserError = Error & { type?: string; status?: number; limit?: number };

const describeError = (error: BodyParserError): { status: number; message: string } => {
	switch (error.type) {
		case "entity.too.large":
			return {
				status: 413,
				message:
					`The message is too large to send (the limit is ${MAX_BODY_BYTES / (1024 * 1024)} MB). ` +
					"Attach fewer or smaller images.",
			};
		case "entity.parse.failed":
			return { status: 400, message: "The request body is not valid JSON." };
		default:
			return {
				status: error.status && error.status >= 400 ? error.status : 400,
				message: "Invalid request body.",
			};
	}
};

/**
 * Parses JSON bodies like `express.json`, but answers a body it cannot take (too large, not JSON) with the API's
 * usual `{ ok: false, error }` JSON instead of Express's HTML error page, so the UI can show why.
 */
export const parseJsonBody = (limit: number = MAX_BODY_BYTES): RequestHandler => {
	const parse = express.json({ limit });
	// Named, so its trace span reads "middleware - parseJsonBody".
	const parseJsonBody: RequestHandler = (req, res, next) => {
		parse(req, res, (error?: unknown) => {
			if (!error) {
				return next();
			}
			const { status, message } = describeError(error as BodyParserError);
			res.status(status).json({ ok: false, error: message });
		});
	};
	return parseJsonBody;
};
