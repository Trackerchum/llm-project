import { describe, expect, it, vi } from "vitest";
import { requireAgentToken } from "./requireAgentToken";

const run = (headers: Record<string, string | string[]>) => {
	const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
	const next = vi.fn();
	requireAgentToken("s3cret")({ headers } as never, res as never, next);
	return { res, next };
};

describe("requireAgentToken", () => {
	it("lets requests with the right token through", () => {
		const { res, next } = run({ "x-agent-token": "s3cret" });
		expect(next).toHaveBeenCalledTimes(1);
		expect(res.status).not.toHaveBeenCalled();
	});

	it.each([
		["missing", {}],
		["wrong", { "x-agent-token": "nope" }],
		["empty", { "x-agent-token": "" }],
		["a longer wrong value", { "x-agent-token": "s3cret-and-more" }],
	])("rejects a %s token with 401", (_name, headers) => {
		const { res, next } = run(headers);
		expect(next).not.toHaveBeenCalled();
		expect(res.status).toHaveBeenCalledWith(401);
		expect(res.json).toHaveBeenCalledWith({ ok: false, error: "Unauthorized." });
	});

	it("uses the first value if the header is repeated", () => {
		expect(run({ "x-agent-token": ["s3cret", "other"] }).next).toHaveBeenCalledTimes(1);
		expect(run({ "x-agent-token": ["other", "s3cret"] }).next).not.toHaveBeenCalled();
	});
});
