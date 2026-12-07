import { ReactNode } from "react";
import { Outlet, useMatches } from "react-router-dom";
import Header from "../header";
import Footer from "../footer";
import NotificationCentre from "../notificationCentre";
import "./Layout.scss";

export type RouteHandle = {
	/** The page fills the space under the header and scrolls inside itself, with no footer. */
	fullBleed?: boolean;
};

interface Props {
	/** What to show instead of the matched route. */
	readonly children?: ReactNode;
}

/** The shell every page renders in. */
const Layout = ({ children }: Props) => {
	const fullBleed = useMatches().some((match) => (match.handle as RouteHandle | undefined)?.fullBleed);

	return (
		<div className={fullBleed ? "layout layout--fullBleed" : "layout"}>
			<a className="layout__skipLink" href="#main">
				Skip to content
			</a>
			<Header />
			<main id="main" className={fullBleed ? "layout__main" : "layout__main container"} tabIndex={-1}>
				{children ?? <Outlet />}
			</main>
			{!fullBleed && <Footer />}
			<NotificationCentre />
		</div>
	);
};

export default Layout;
