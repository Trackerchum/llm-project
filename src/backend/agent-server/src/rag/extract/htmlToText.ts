import { decodeEntities } from "./decodeEntities";

type ExtractedPage = { title: string; text: string };

/** Elements whose content is never readable page text. */
const NON_CONTENT = ["script", "style", "noscript", "template", "svg", "math", "iframe", "object", "canvas", "head"];

/** Elements that usually hold navigation, chrome or widgets rather than the page's content. */
const BOILERPLATE = ["nav", "header", "footer", "aside", "form", "button", "select", "dialog", "menu", "figure"];

/** Elements whose boundaries end a paragraph (a blank line, which the chunker splits on). */
const PARAGRAPHS =
	"address|article|blockquote|details|div|dl|fieldset|figcaption|h[1-6]|hr|main|ol|p|pre|section|table|ul";

/** Elements whose boundaries end a line. */
const LINES = "br|dd|dt|summary|tbody|td|tfoot|th|thead|tr";

const removeElements = (html: string, tags: string[]): string =>
	tags.reduce(
		(result, tag) => result.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi"), " "),
		html,
	);

/** Elements whose class, id or role marks them as cookie banners, menus, share bars and the like. */
const removeMarkedBoilerplate = (html: string): string =>
	html.replace(
		/<(div|section|ul|p)\b[^>]*\b(?:class|id|role)\s*=\s*["'][^"']*\b(?:cookie|consent|banner|navigation|navbar|menu|breadcrumb|sidebar|share|social|newsletter|subscribe|advert|ads|promo|related|comments?|popup|modal|skip-link)\b[^"']*["'][^>]*>[\s\S]*?<\/\1\s*>/gi,
		" ",
	);

/** Marks a paragraph boundary while lines are cleaned up (a private-use character, so not whitespace). */
const PARAGRAPH_BREAK = String.fromCharCode(0xe000);

const toPlainText = (html: string): string => {
	const text = html
		.replace(/<li\b[^>]*>/gi, "\n- ")
		.replace(new RegExp(`</?(?:${PARAGRAPHS})\\b[^>]*>`, "gi"), `\n${PARAGRAPH_BREAK}\n`)
		.replace(new RegExp(`</?(?:${LINES})\\b[^>]*>`, "gi"), "\n")
		.replace(/<[^>]+>/g, "");

	return decodeEntities(text)
		.split("\n")
		.map((line) => line.replace(/\s+/g, " ").trim())
		.filter((line) => line.length > 1 || line === PARAGRAPH_BREAK)
		.join("\n")
		.replace(new RegExp(`(?:\\n?${PARAGRAPH_BREAK}\\n?)+`, "g"), "\n\n")
		.trim();
};

/** The longest <article>/<main> element, if it holds most of the page's text. */
const findMainContent = (html: string): string | null => {
	const candidates = [...html.matchAll(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((match) => match[2]);
	if (!candidates.length) {
		return null;
	}
	const longest = candidates.reduce((best, candidate) => (candidate.length > best.length ? candidate : best));
	return toPlainText(longest).length >= 400 ? longest : null;
};

/**
 * Extracts the title and readable text of an HTML page, without a DOM: drops scripts, styles and the usual page
 * chrome (navigation, headers, footers, cookie banners), prefers the <article> or <main> element when there is one,
 * and turns block elements into line breaks.
 */
const htmlToText = (html: string): ExtractedPage => {
	const title = toPlainText(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ");

	const withoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
	const content = removeElements(withoutComments, NON_CONTENT);
	const main = findMainContent(content);
	const body = main ?? /<body\b[^>]*>([\s\S]*)<\/body\s*>/i.exec(content)?.[1] ?? content;
	// Inside an article, a <header> holds its headline and byline, and a <figure> its captions: keep those.
	const boilerplate = main ? BOILERPLATE.filter((tag) => tag !== "header" && tag !== "figure") : BOILERPLATE;
	const cleaned = removeMarkedBoilerplate(removeElements(body, boilerplate));

	return { title, text: toPlainText(cleaned) };
};

export { htmlToText, type ExtractedPage };
