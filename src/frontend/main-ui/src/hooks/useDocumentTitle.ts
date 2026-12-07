import { useEffect } from "react";

const siteTitle = "Chat with AI";

/** Sets the browser tab's title, so each page can be told apart (and is announced) by screen readers. */
const useDocumentTitle = (title?: string) => {
	useEffect(() => {
		document.title = title ? `${title} · ${siteTitle}` : siteTitle;
	}, [title]);
};

export default useDocumentTitle;
