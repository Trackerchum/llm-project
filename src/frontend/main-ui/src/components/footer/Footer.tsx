import { Link } from "react-router-dom";
import { appName } from "../../helpers/constants";
import "./Footer.scss";

const Footer = () => {
	return (
		<footer className="footer">
			<div className="footer__inner container">
				<p>
					<Link to="/">{appName}</Link> · Chat with open AI models, run on this app's own server.
				</p>
			</div>
		</footer>
	);
};

export default Footer;
