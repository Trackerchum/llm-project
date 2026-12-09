import Icon from "../../../components/icon";
import "./CompressionMarker.scss";

interface Props {
	/** The summary that replaced the messages above the marker. */
	readonly summary: string;
	/** When the chat was compressed (ISO 8601). */
	readonly compressedAt: string;
}

const formatTime = (iso: string): string | undefined => {
	const date = new Date(iso);
	return Number.isNaN(date.getTime())
		? undefined
		: date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

/**
 * Marks where a chat filled the model's context window and was compressed: the messages above it were summarised,
 * and the model goes on from the summary, which can be shown.
 */
const CompressionMarker = ({ summary, compressedAt }: Props) => {
	const time = formatTime(compressedAt);
	return (
		<div className="compressionMarker" role="note" aria-label="Chat compressed">
			<p className="compressionMarker__label">
				<Icon name="layers" size={1} />
				<span>
					Context window full: the messages above were summarised
					{time && (
						<>
							{" on "}
							<time dateTime={compressedAt}>{time}</time>
						</>
					)}
				</span>
			</p>
			<p className="compressionMarker__hint">
				The model now sees the summary instead of them. They're still saved here.
			</p>
			<details className="compressionMarker__details">
				<summary>Show the summary</summary>
				<p className="compressionMarker__summary">{summary}</p>
			</details>
		</div>
	);
};

export default CompressionMarker;
