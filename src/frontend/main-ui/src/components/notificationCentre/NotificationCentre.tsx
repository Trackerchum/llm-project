import { useNotifications } from "../../globalProvider/GlobalProvider";
import { useEffect, useRef } from "react";
import { Notification } from "../../types/notification";
import Icon, { IconName } from "../icon";
import "./NotificationCentre.scss";

const icons: Record<Notification["type"], IconName> = {
	Success: "checkCircle",
	Warning: "alert",
	Error: "alert",
};

/**
 * How long a notification stays, unless it sets its own timeout. Errors stay until dismissed, so there's time to read
 * them and nobody misses what went wrong.
 */
const defaultTimeoutMs = (notification: Notification): number | undefined =>
	notification.timeout ?? (notification.type === "Error" ? undefined : 5000);

const NotificationCentre = () => {
	const timersRef = useRef<Map<string, number>>(new Map());
	const { notifications, removeNotification } = useNotifications();

	useEffect(() => {
		notifications.forEach((notification) => {
			const timeoutMs = defaultTimeoutMs(notification);
			if (timersRef.current.has(notification.id) || timeoutMs === undefined) {
				return;
			}

			const timerId = window.setTimeout(() => {
				removeNotification(notification.id);
				timersRef.current.delete(notification.id);
			}, timeoutMs);

			timersRef.current.set(notification.id, timerId);
		});

		const activeNotificationIds = new Set(notifications.map((notification) => notification.id));
		timersRef.current.forEach((timerId, notificationId) => {
			if (!activeNotificationIds.has(notificationId)) {
				window.clearTimeout(timerId);
				timersRef.current.delete(notificationId);
			}
		});
	}, [notifications, removeNotification]);

	useEffect(() => {
		// The Map instance never changes, so capturing it here is safe and satisfies exhaustive-deps.
		const timers = timersRef.current;
		return () => {
			timers.forEach((timerId) => {
				window.clearTimeout(timerId);
			});
			timers.clear();
		};
	}, []);

	// The region is always on the page, so screen readers announce each notification as it's added.
	return (
		<section className="notificationCentre" aria-label="Notifications" aria-live="polite">
			{notifications.map((notification) => (
				<div key={notification.id} className={`notification notification--${notification.type.toLowerCase()}`}>
					<span className="notification__icon">
						<Icon name={icons[notification.type]} />
					</span>
					<p className="notification__text">
						<span className="visually-hidden">{notification.type}: </span>
						{notification.text}
					</p>
					<button
						type="button"
						className="notification__dismiss"
						onClick={() => removeNotification(notification.id)}
						aria-label={`Dismiss ${notification.type.toLowerCase()} notification`}
					>
						<Icon name="close" size={1} />
					</button>
				</div>
			))}
		</section>
	);
};

export default NotificationCentre;
