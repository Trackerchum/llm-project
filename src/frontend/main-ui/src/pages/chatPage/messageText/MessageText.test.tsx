import { render, screen, within } from "@testing-library/react";
import MessageText from "./MessageText";
import { splitSources } from "./splitSources";

const answer =
	"Grand Theft Auto VI is heralded as a masterpiece [3].\n\n" +
	"Sources:\n" +
	"[3] Best Video Games of 2026 So Far: From GTA VI to Zelda - https://www.esquire.com/entertainment/a74481334/best-video-games/\n" +
	"[4] The Best Games of 2026 - https://www.ign.com/articles/the-best-video-games-of-2026";

describe("splitSources", () => {
	it("splits the source list off the answer", () => {
		expect(splitSources(answer)).toEqual({
			body: "Grand Theft Auto VI is heralded as a masterpiece [3].",
			sources: [
				{
					id: 3,
					title: "Best Video Games of 2026 So Far: From GTA VI to Zelda",
					url: "https://www.esquire.com/entertainment/a74481334/best-video-games/",
					site: "esquire.com",
				},
				{
					id: 4,
					title: "The Best Games of 2026",
					url: "https://www.ign.com/articles/the-best-video-games-of-2026",
					site: "ign.com",
				},
			],
		});
	});

	it("keeps a title that contains ' - '", () => {
		const { sources } = splitSources(
			"Answer.\n\nSources:\n[1] Spain - Brazil: match report - https://news.example/a",
		);
		expect(sources[0]).toMatchObject({ title: "Spain - Brazil: match report", url: "https://news.example/a" });
	});

	it("falls back to the site for a blank title", () => {
		const { sources } = splitSources("Answer.\n\nSources:\n[1]  - https://news.example/a");
		expect(sources[0].title).toBe("news.example");
	});

	it("leaves text without a well-formed source list alone", () => {
		for (const text of [
			"No sources here.",
			"Sources:\n[1] Not after a blank line - https://news.example/a",
			"Answer.\n\nSources:\nThe model wrote this itself.",
			"Answer.\n\nSources:\n[1] Not a web link - javascript:alert(1)",
		]) {
			expect(splitSources(text)).toEqual({ body: text, sources: [] });
		}
	});
});

describe("MessageText", () => {
	it("shows each source as a link titled by the page, opening in a new tab", () => {
		render(<MessageText text={answer} />);

		const list = screen.getByRole("list", { name: "Sources" });
		const link = within(list).getByRole("link", { name: "The Best Games of 2026" });
		expect(link).toHaveAttribute("href", "https://www.ign.com/articles/the-best-video-games-of-2026");
		expect(link).toHaveAttribute("target", "_blank");
		expect(link).toHaveAttribute("rel", "noopener noreferrer");
		expect(within(list).getAllByRole("listitem")).toHaveLength(2);
		expect(screen.queryByText(/https:\/\//)).not.toBeInTheDocument();
	});

	it("shows plain text as it is", () => {
		render(<MessageText text="Just an answer." />);
		expect(screen.getByText("Just an answer.")).toBeInTheDocument();
		expect(screen.queryByRole("list")).not.toBeInTheDocument();
	});
});
