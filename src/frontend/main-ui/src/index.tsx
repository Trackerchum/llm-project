import React from "react";
import ReactDOM from "react-dom/client";
import "./index.scss";
import App from "./components/App";
import reportWebVitals from "./reportWebVitals";
import { GlobalProvider } from "./globalProvider";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
root.render(
	<React.StrictMode>
		<GlobalProvider>
			<App />
		</GlobalProvider>
	</React.StrictMode>,
);

// To measure performance, pass a function that receives the results, e.g. reportWebVitals(console.log).
reportWebVitals();
