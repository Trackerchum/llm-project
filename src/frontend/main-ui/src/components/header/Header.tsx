import { Link, NavLink } from "react-router-dom";
import { useAuth } from "../../globalProvider";
import { appName } from "../../helpers/constants";
import Icon from "../icon";
import ThemeToggle from "../themeToggle";
import "./Header.scss";

const navLinkClass = ({ isActive }: { isActive: boolean }) => (isActive ? "header__link active" : "header__link");

const Header = () => {
	const { user } = useAuth();

	return (
		<header className="header">
			<div className="header__inner">
				<Link to="/" className="header__brand">
					<span className="header__logo" aria-hidden="true">
						<Icon name="sparkle" size={1.1} />
					</span>
					<span className="header__brandText">{appName}</span>
				</Link>
				<nav className="header__nav" aria-label="Main">
					<NavLink to="/chat" className={navLinkClass}>
						Chat
					</NavLink>
				</nav>
				<div className="header__actions">
					<ThemeToggle />
					{user ? (
						<NavLink to="/account" className={navLinkClass}>
							<Icon name="user" size={1.1} />
							<span>Account</span>
						</NavLink>
					) : (
						<Link to="/login" className="header__cta">
							Login/sign up
						</Link>
					)}
				</div>
			</div>
		</header>
	);
};

export default Header;
