import { splitSources } from "./splitSources";
import "./MessageText.scss";

interface Props {
	text: string;
}

/** A chat message's text, with any source list the assistant appended shown as links titled by the page. */
const MessageText = ({ text }: Props) => {
	const { body, sources } = splitSources(text);

	return (
		<>
			{body}
			{sources.length > 0 && (
				<div className="messageSources">
					<div className="messageSourcesHeading" aria-hidden="true">
						Sources
					</div>
					<ol aria-label="Sources">
						{sources.map((source) => (
							<li key={source.id}>
								<span className="messageSourceId" aria-hidden="true">
									{source.id}
								</span>
								<a href={source.url} target="_blank" rel="noopener noreferrer" title={source.url}>
									{source.title}
								</a>
								<span className="messageSourceSite">{source.site}</span>
							</li>
						))}
					</ol>
				</div>
			)}
		</>
	);
};

export default MessageText;
