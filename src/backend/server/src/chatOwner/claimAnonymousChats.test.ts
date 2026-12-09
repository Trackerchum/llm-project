import { beforeEach, describe, expect, it, vi } from "vitest";
import { claimAnonymousChats } from "./claimAnonymousChats";

const mockMove = vi.fn();
vi.mock("./chatHistoryStore", () => ({
	moveAnonymousChatsToUser: (...args: unknown[]) => mockMove(...args),
}));

const clients = { mongoClient: {}, redisClient: {} } as never;

/** A request from a signed-in user that still carries anonymous session `sessionId`. */
const signedInRequest = (sessionId: string) => {
	const res = {
		locals: { chatOwner: { kind: "user", userId: "user-1" }, leftoverAnonymousSessionId: sessionId },
		clearCookie: vi.fn(),
	};
	const next = vi.fn();
	const done = claimAnonymousChats(clients)({ secure: false } as never, res as never, next);
	return { res, next, done };
};

beforeEach(() => mockMove.mockReset());

describe("claimAnonymousChats", () => {
	it("moves a session's chats once when several requests arrive together, and lets them all wait for it", async () => {
		let finishMove!: (moved: number) => void;
		mockMove.mockReturnValue(new Promise((resolve) => (finishMove = resolve)));

		const first = signedInRequest("session-a");
		const second = signedInRequest("session-a");
		await new Promise((resolve) => setImmediate(resolve));

		expect(mockMove).toHaveBeenCalledTimes(1);
		expect(first.next).not.toHaveBeenCalled();
		expect(second.next).not.toHaveBeenCalled();

		finishMove(2);
		await Promise.all([first.done, second.done]);
		expect(first.next).toHaveBeenCalled();
		expect(second.next).toHaveBeenCalled();
		expect(first.res.clearCookie).toHaveBeenCalled();
		expect(second.res.clearCookie).toHaveBeenCalled();
	});

	it("tries again on a later request once a move has failed, keeping the cookie meanwhile", async () => {
		mockMove.mockRejectedValueOnce(new Error("mongo down")).mockResolvedValueOnce(1);

		const failed = signedInRequest("session-b");
		await failed.done;
		expect(failed.next).toHaveBeenCalled();
		expect(failed.res.clearCookie).not.toHaveBeenCalled();

		const retried = signedInRequest("session-b");
		await retried.done;
		expect(mockMove).toHaveBeenCalledTimes(2);
		expect(retried.res.clearCookie).toHaveBeenCalled();
	});
});
