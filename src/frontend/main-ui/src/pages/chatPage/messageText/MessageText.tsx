import { splitSources } from "./splitSources";
import "./MessageText.scss";

interface Props {
	text: string;
}

/**
 * A chat message's text, with any source list the assistant appended shown as links titled by the page. When the
 * answer cites some of the sources, the ones it does not cite are marked as such.
 */
const MessageText = ({ text }: Props) => {
	const { body, sources } = splitSources(text);
	const markUncited = sources.some((source) => source.cited);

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
							<li
								key={source.id}
								className={markUncited && !source.cited ? "messageSourceUncited" : undefined}
							>
								<span className="messageSourceId" aria-hidden="true">
									{source.id}
								</span>
								<a href={source.url} target="_blank" rel="noopener noreferrer" title={source.url}>
									{source.title}
								</a>
								<span className="messageSourceSite">{source.site}</span>
								{markUncited && !source.cited && <span className="messageSourceNote">not cited</span>}
							</li>
						))}
					</ol>
				</div>
			)}
		</>
	);
};

export default MessageText;
