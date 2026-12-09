import { describe, expect, it } from "vitest";
import { decodeEntities } from "./decodeEntities";
import { htmlToText } from "./htmlToText";

const paragraph = (words: number, word = "content") => `<p>${Array(words).fill(word).join(" ")}.</p>`;

describe("htmlToText", () => {
	it("returns the title and the body text without scripts, styles or page chrome", () => {
		const html = `<!doctype html><html><head><title>My &amp; Page</title><style>p{}</style></head><body>
			<nav><a href="/">Home</a><a href="/about">About</a></nav>
			<header>Site name</header>
			<script>var tracking = true;</script>
			<h1>Heading</h1>
			<p>First paragraph with <b>bold</b> text.</p>
			<p>Second&nbsp;paragraph &#8211; with entities &#x2014; here.</p>
			<div class="cookie-banner"><p>We use cookies</p></div>
			<footer>Copyright</footer>
		</body></html>`;

		const page = htmlToText(html);

		expect(page.title).toBe("My & Page");
		expect(page.text).toBe(
			"Heading\n\nFirst paragraph with bold text.\n\nSecond paragraph – with entities — here.",
		);
	});

	it("prefers the <article> when it holds enough text", () => {
		const html = `<body><div>${paragraph(20, "sidebar")}</div><article><header>Byline</header>${paragraph(100)}</article></body>`;

		const page = htmlToText(html);

		expect(page.text).toContain("Byline");
		expect(page.text).toContain("content content");
		expect(page.text).not.toContain("sidebar");
	});

	it("ignores an <article> too short to be the main content", () => {
		const html = `<body><article>Teaser</article>${paragraph(100)}</body>`;

		expect(htmlToText(html).text).toContain("Teaser");
	});

	it("separates paragraphs with a blank line, and puts list items and table rows on their own lines", () => {
		const page = htmlToText(
			"<body><ul><li>one</li><li>two</li></ul><table><tr><td>cell</td></tr><tr><td>row</td></tr></table></body>",
		);

		expect(page.text).toBe("- one\n- two\n\ncell\nrow");
	});
});

describe("decodeEntities", () => {
	it("decodes numeric and named references and leaves unknown ones", () => {
		expect(decodeEntities("&lt;a&gt; &#65;&#x42; &eacute; &bogus; &#0;")).toBe("<a> AB é &bogus; &#0;");
	});
});
