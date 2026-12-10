import { describe, expect, it } from "vitest";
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
					cited: true,
				},
				{
					id: 4,
					title: "The Best Games of 2026",
					url: "https://www.ign.com/articles/the-best-video-games-of-2026",
					site: "ign.com",
					cited: false,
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

	it("marks the sources the answer cites, including grouped citations", () => {
		const { sources } = splitSources(
			"A [2]. B [1, 4]. C [9].\n\nSources:\n" +
				[
					"[1] One - https://one.example",
					"[2] Two - https://two.example",
					"[3] Three - https://three.example",
				].join("\n"),
		);
		expect(sources.map((source) => [source.id, source.cited])).toEqual([
			[1, true],
			[2, true],
			[3, false],
		]);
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

	it("marks the sources the answer does not cite", () => {
		render(<MessageText text={answer} />);

		const [cited, uncited] = within(screen.getByRole("list", { name: "Sources" })).getAllByRole("listitem");
		expect(within(cited).queryByText("not cited")).not.toBeInTheDocument();
		expect(within(uncited).getByText("not cited")).toBeInTheDocument();
	});

	it("does not mark sources when the answer cites none of them", () => {
		render(<MessageText text={answer.replace(" [3]", "")} />);

		expect(screen.queryByText("not cited")).not.toBeInTheDocument();
		expect(within(screen.getByRole("list", { name: "Sources" })).getAllByRole("listitem")).toHaveLength(2);
	});

	it("shows plain text as it is", () => {
		render(<MessageText text="Just an answer." />);
		expect(screen.getByText("Just an answer.")).toBeInTheDocument();
		expect(screen.queryByRole("list")).not.toBeInTheDocument();
	});

	it("renders the answer's Markdown", () => {
		render(
			<MessageText
				text={[
					"### Quick Fix Checklist",
					"",
					"Use **bold** and `code`.",
					"",
					"| Area | Action |",
					"| :--- | :--- |",
					"| **Results** | Add metrics. |",
					"",
					"- one",
					"- two",
				].join("\n")}
			/>,
		);

		// The page's title is the h1, so "###" becomes an h4.
		expect(screen.getByRole("heading", { level: 4, name: "Quick Fix Checklist" })).toBeInTheDocument();
		expect(screen.getByText("bold").tagName).toBe("STRONG");
		expect(screen.getByText("code").tagName).toBe("CODE");
		const table = within(screen.getByRole("region", { name: "Table" })).getByRole("table");
		expect(within(table).getByRole("columnheader", { name: "Area" })).toBeInTheDocument();
		expect(within(table).getByRole("cell", { name: "Results" })).toBeInTheDocument();
		expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["one", "two"]);
	});

	it("keeps single line breaks", () => {
		const { container } = render(<MessageText text={"First line\nSecond line"} />);
		expect(container.querySelector("br")).toBeInTheDocument();
	});

	it("opens links in a new tab and drops unsafe ones", () => {
		render(<MessageText text="[Docs](https://example.com/docs) and [bad](javascript:alert(1))" />);

		const link = screen.getByRole("link", { name: "Docs" });
		expect(link).toHaveAttribute("target", "_blank");
		expect(link).toHaveAttribute("rel", "noopener noreferrer");
		expect(screen.getByText("bad").closest("a")).not.toHaveAttribute("href", expect.stringContaining("javascript"));
	});

	it("does not render raw HTML or load images", () => {
		const { container } = render(
			<MessageText text={"<script>alert(1)</script><b>raw</b>\n\n![a chart](https://tracker.example/x.png)"} />,
		);

		expect(container.querySelector("script, b, img")).not.toBeInTheDocument();
		expect(screen.getByText("a chart")).toBeInTheDocument();
	});

	it("leaves citations as text", () => {
		render(<MessageText text={answer} />);
		expect(screen.getByText(/heralded as a masterpiece \[3\]\./)).toBeInTheDocument();
	});
});
