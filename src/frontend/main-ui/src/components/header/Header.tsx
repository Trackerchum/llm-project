import { useAuth } from "../../globalProvider";
import { appName } from "../../helpers/constants";
import "./Header.scss";

const Header = () => {
	const { user } = useAuth();

	return (
		<header className="Header">
			<div className="container">
				<div className="navBar">
					<a href="/">{appName}</a>
					{user && (
						<>
							<a href="/chat">Chat</a>
						</>
					)}
					{/* <a href="/mcp">MCP test</a>
					<p>|</p> */}
				</div>
				<div>{user ? <a href="/account">Account</a> : <a href="/login">Login/sign up</a>}</div>
			</div>
		</header>
	);
};

export default Header;
