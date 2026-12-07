import { ButtonHTMLAttributes, ReactNode } from "react";
import Icon, { IconName } from "../icon";
import "./Button.scss";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
	readonly children?: ReactNode;
	readonly variant?: ButtonVariant;
	readonly size?: "sm" | "md";
	readonly type?: "button" | "submit";
	/** Shows a spinner and disables the button while an action runs. */
	readonly loading?: boolean;
	readonly icon?: IconName;
	/** A square button holding only its icon: give it an aria-label. */
	readonly iconOnly?: boolean;
	readonly fullWidth?: boolean;
}

const Button = ({
	children,
	variant = "primary",
	size = "md",
	type = "button",
	loading = false,
	icon,
	iconOnly = false,
	fullWidth = false,
	disabled,
	className,
	...rest
}: Props) => {
	const classes = [
		"button",
		`button--${variant}`,
		`button--${size}`,
		iconOnly && "button--iconOnly",
		fullWidth && "button--fullWidth",
		className,
	]
		.filter(Boolean)
		.join(" ");

	return (
		<button
			{...rest}
			type={type}
			className={classes}
			disabled={disabled || loading}
			aria-busy={loading || undefined}
		>
			{loading ? (
				<span className="button__spinner" aria-hidden="true" />
			) : (
				icon && <Icon name={icon} size={size === "sm" ? 1 : 1.15} />
			)}
			{!iconOnly && children}
		</button>
	);
};

export default Button;
