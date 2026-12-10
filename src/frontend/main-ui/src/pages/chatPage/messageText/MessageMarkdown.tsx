import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import "./MessageMarkdown.scss";

interface Props {
	text: string;
}

/**
 * The page's own title is the only h1, so a reply's headings start one level down: "#" is an h2, "##" an h3, and so
 * on, keeping the outline in order.
 */
const headings: Components = {
	h1: ({ node: _node, children, ...props }) => <h2 {...props}>{children}</h2>,
	h2: ({ node: _node, children, ...props }) => <h3 {...props}>{children}</h3>,
	h3: ({ node: _node, children, ...props }) => <h4 {...props}>{children}</h4>,
	h4: ({ node: _node, children, ...props }) => <h5 {...props}>{children}</h5>,
	h5: ({ node: _node, children, ...props }) => <h6 {...props}>{children}</h6>,
	h6: ({ node: _node, children, ...props }) => <h6 {...props}>{children}</h6>,
};

const components: Components = {
	...headings,
	// Links in a reply leave the app, so they open in a new tab rather than replacing the chat.
	a: ({ node: _node, children, ...props }) => (
		<a {...props} target="_blank" rel="noopener noreferrer">
			{children}
		</a>
	),
	// A wide table scrolls inside its own box rather than making the page scroll sideways. The box takes focus so
	// keyboard users can scroll it too.
	table: ({ node: _node, ...props }) => (
		<div className="messageMarkdown__tableScroll" tabIndex={0} role="region" aria-label="Table">
			<table {...props} />
		</div>
	),
	// Images are not loaded (see below): their alt text stands in for them.
	img: ({ alt }) => (alt ? <span className="messageMarkdown__imageAlt">{alt}</span> : null),
};

/**
 * Renders an assistant reply's Markdown: headings, lists, emphasis, code, tables and the other GitHub extensions.
 * Raw HTML in the reply is left out, never run, and images are not loaded (their alt text is shown instead), so a
 * reply cannot make the browser fetch an address the model was talked into writing.
 */
const MessageMarkdown = ({ text }: Props) => (
	<div className="messageMarkdown">
		<Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
			{text}
		</Markdown>
	</div>
);

export default MessageMarkdown;
