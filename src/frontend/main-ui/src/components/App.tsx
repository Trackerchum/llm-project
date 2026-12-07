import { useEffect } from "react";
import { RouterProvider } from "react-router-dom";
import { router } from "../router";
import { useNotifications } from "../globalProvider";
import { SESSION_EXPIRED_MESSAGE, subscribeToSession } from "../auth/session";
import { Guid } from "../helpers/Guid";

/** Mounts the router; the header, footer and notifications live in the layout route (components/layout). */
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

	return <RouterProvider router={router} />;
};

export default App;
