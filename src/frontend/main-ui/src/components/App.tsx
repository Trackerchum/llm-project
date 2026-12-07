import React, { useEffect } from "react";
import Header from "./header";
import Footer from "./footer";
import "./App.scss";
import { RouterProvider } from "react-router-dom";
import { router } from "../router";
import NotificationCentre from "./notificationCentre";
import { useNotifications } from "../globalProvider";
import { SESSION_EXPIRED_MESSAGE, subscribeToSession } from "../auth/session";
import { Guid } from "../helpers/Guid";

const App = () => {
	const { addNotification } = useNotifications();

	// When the session runs out for good, take the user home and tell them why they are no longer signed in.
	useEffect(
		() =>
			subscribeToSession({
				onExpired: () => {
					addNotification({
						id: Guid.NewGuid(),
						text: SESSION_EXPIRED_MESSAGE,
						type: "Warning",
						timeout: 10000,
					});
					void router.navigate("/");
				},
			}),
		[addNotification],
	);

	return (
		<div className="App">
			<Header />
			<main className="container">
				<RouterProvider router={router} />
			</main>
			<NotificationCentre />
			<Footer />
		</div>
	);
};

export default App;
