import { icons, filled, IconName } from "./icons";
import "./Icon.scss";

interface Props {
	readonly name: IconName;
	/** In em, so the icon scales with the text around it. */
	readonly size?: number;
	readonly className?: string;
}

/** A decorative icon: hidden from screen readers, so give the control it sits in a name of its own. */
const Icon = ({ name, size = 1.25, className }: Props) => {
	const isFilled = filled.has(name);
	return (
		<svg
			className={className ? `icon ${className}` : "icon"}
			viewBox="0 0 24 24"
			width={`${size}em`}
			height={`${size}em`}
			fill={isFilled ? "currentColor" : "none"}
			stroke={isFilled ? "none" : "currentColor"}
			strokeWidth={2}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			focusable="false"
		>
			{icons[name].map((d) => (
				<path key={d} d={d} />
			))}
		</svg>
	);
};

export default Icon;
