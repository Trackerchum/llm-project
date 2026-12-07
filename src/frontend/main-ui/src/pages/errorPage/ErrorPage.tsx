import { isRouteErrorResponse, Link, useRouteError } from "react-router-dom";
import { useDocumentTitle } from "../../hooks";
import "./ErrorPage.scss";

/** Shown for an address no route matches, and when a page fails to render. */
const ErrorPage = () => {
	const error = useRouteError();
	// No error means the catch-all route matched: nothing lives at this address.
	const notFound = !error || (isRouteErrorResponse(error) && error.status === 404);
	const title = notFound ? "Page not found" : "Something went wrong";

	useDocumentTitle(title);

	return (
		<div className="errorPage">
			<p className="errorPage__code">{notFound ? "404" : "Error"}</p>
			<h1>{title}</h1>
			<p className="errorPage__text">
				{notFound
					? "There's nothing at this address. It may have moved, or the link may be wrong."
					: "This page hit a problem. Try again, or head back to the start."}
			</p>
			<div className="errorPage__actions">
				<Link to="/" className="errorPage__action primary">
					Go home
				</Link>
				<Link to="/chat" className="errorPage__action">
					Open chat
				</Link>
			</div>
		</div>
	);
};

export default ErrorPage;
