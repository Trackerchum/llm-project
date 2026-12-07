import "./LoadingText.scss";

interface Props {
	readonly text?: string;
}

/**
 * Text with animated dots after it. The dots are CSS and hidden from screen readers, so in a live region the text is
 * announced once rather than every time a dot appears.
 */
const LoadingText = ({ text = "Loading" }: Props) => (
	<span className="loadingText">
		<span>{text}</span>
		<span className="loadingText__dots" aria-hidden="true">
			<span />
			<span />
			<span />
		</span>
	</span>
);

export default LoadingText;
