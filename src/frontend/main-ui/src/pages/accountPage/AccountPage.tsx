import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../globalProvider";
import Button from "../../components/button";
import AuthLayout from "../../components/authLayout";
import { useDocumentTitle } from "../../hooks";
import "./AccountPage.scss";

const AccountPage = () => {
	useDocumentTitle("Your account");
	const navigate = useNavigate();
	const { user, logoutUser } = useAuth();

	if (!user) {
		return (
			<AuthLayout title="Your account" subtitle="You're not logged in.">
				<div className="accountPage__actions">
					<Link to="/login" className="accountPage__link primary">
						Log in
					</Link>
					<Link to="/register" className="accountPage__link">
						Create an account
					</Link>
				</div>
			</AuthLayout>
		);
	}

	const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ");

	return (
		<AuthLayout title="Your account" subtitle="The details you signed up with.">
			<dl className="accountPage__details">
				<div>
					<dt>Name</dt>
					<dd>{fullName || "Not given"}</dd>
				</div>
				<div>
					<dt>Email</dt>
					<dd>{user.email}</dd>
				</div>
			</dl>
			<Button
				variant="secondary"
				icon="logOut"
				fullWidth
				onClick={() => {
					void logoutUser();
					navigate("/");
				}}
			>
				Log out
			</Button>
		</AuthLayout>
	);
};

export default AccountPage;
