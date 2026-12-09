import { ReactNode, useEffect, useRef } from "react";
import Button from "../button";
import "./Sidebar.scss";

interface SidebarProps {
	/** Referenced by the toggle's aria-controls. */
	readonly id: string;
	readonly title: string;
	readonly isOpen: boolean;
	/** A drawer over the page (small screens) rather than a column beside it. */
	readonly modal: boolean;
	readonly onClose: () => void;
	readonly children: ReactNode;
}

/**
 * A panel beside the page on large screens, and a drawer that slides over it on small ones. As a drawer it closes on
 * Esc, a click outside it or its close button, and takes focus when it opens. When closed it's inert, so nothing in
 * it can be focused or read.
 */
const Sidebar = ({ id, title, isOpen, modal, onClose, children }: SidebarProps) => {
	const asideRef = useRef<HTMLElement>(null);

	useEffect(() => {
		if (!modal || !isOpen) {
			return;
		}
		// Wait a tick: until the browser has restyled the drawer as open (visible, not inert), it can't take focus.
		const timer = window.setTimeout(() =>
			asideRef.current?.querySelector<HTMLElement>("button, a[href], input, select, textarea")?.focus(),
		);
		return () => window.clearTimeout(timer);
	}, [modal, isOpen]);

	const classes = ["sidebar", isOpen ? "sidebar--open" : "sidebar--closed", modal && "sidebar--modal"]
		.filter(Boolean)
		.join(" ");

	return (
		<>
			{modal && isOpen && <div className="sidebar__backdrop" onClick={onClose} aria-hidden="true" />}
			{/* Esc anywhere in the open drawer closes it; the controls inside stay the interactive elements. */}
			{/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
			<aside
				id={id}
				ref={asideRef}
				className={classes}
				aria-label={title}
				inert={!isOpen}
				onKeyDown={(e) => {
					if (modal && e.key === "Escape") {
						e.stopPropagation();
						onClose();
					}
				}}
			>
				<div className="sidebar__inner">
					{modal && (
						<div className="sidebar__header">
							<h2 className="sidebar__title">{title}</h2>
							<Button
								variant="ghost"
								icon="close"
								iconOnly
								aria-label={`Close ${title.toLowerCase()}`}
								onClick={onClose}
							/>
						</div>
					)}
					{children}
				</div>
			</aside>
		</>
	);
};

export default Sidebar;
