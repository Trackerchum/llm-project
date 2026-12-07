import { ReactNode } from "react";
import "./AuthLayout.scss";

interface Props {
	readonly title: string;
	readonly subtitle?: ReactNode;
	readonly children: ReactNode;
	/** Under the card, such as a link to the other of sign in and sign up. */
	readonly footer?: ReactNode;
}

/** A centred card for short account pages: sign in, sign up, account details. */
const AuthLayout = ({ title, subtitle, children, footer }: Props) => (
	<div className="authLayout">
		<div className="authLayout__card">
			<div className="authLayout__heading">
				<h1>{title}</h1>
				{subtitle && <p className="authLayout__subtitle">{subtitle}</p>}
			</div>
			{children}
		</div>
		{footer && <p className="authLayout__footer">{footer}</p>}
	</div>
);

export default AuthLayout;
