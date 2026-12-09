import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { User, UserMethods } from "../../models/user";
import { Client } from "../../fetch";
import Form from "../../components/form/Form";
import TextInput from "../../components/form/textInput";
import AuthLayout from "../../components/authLayout";
import { useAuth, useNotifications } from "../../globalProvider";
import { Guid } from "../../helpers/Guid";
import { useDocumentTitle } from "../../hooks";

const LoginPage = () => {
	useDocumentTitle("Log in");
	const navigate = useNavigate();
	const { setUser } = useAuth();
	const { addNotification } = useNotifications();

	const [localUser, setLocalUser] = useState<User>(UserMethods.createWithDefaultProps());
	const [emailError, setEmailError] = useState<string>("");
	const [passwordError, setPasswordError] = useState<string>("");
	const [loading, setLoading] = useState<boolean>(false);

	const userClient = new Client("/api/user");

	const updateUser = (propName: keyof User, newValue: string) => {
		const newUser: User = { ...localUser };
		newUser[propName] = newValue.trim();
		setLocalUser(newUser);
	};

	const onSubmit = async () => {
		if (UserMethods.fieldsValidForLogin(localUser)) {
			setLoading(true);
			const response = await userClient.post<User>("/login", localUser);

			if (!response.isError) {
				setUser(response.data).then(() => {
					setLoading(false);
					navigate("/");
				});
			} else {
				setLoading(false);
				addNotification({
					id: Guid.NewGuid(),
					text: `There was an issue logging in: ${response.error.toString()}`,
					type: "Error",
				});
			}
		}
	};

	return (
		<AuthLayout
			title="Log in"
			subtitle="Welcome back. Log in to pick up your saved chats on any device."
			footer={
				<>
					Don't have an account? <Link to="/register">Create one</Link>
				</>
			}
		>
			<Form
				submitText="Log in"
				onSubmit={onSubmit}
				submitDisabled={!UserMethods.fieldsValidForLogin(localUser)}
				loading={loading}
			>
				<TextInput
					value={localUser.email}
					onChange={(newValue) => updateUser("email", newValue)}
					name="email"
					labelText="Email"
					type="email"
					autoComplete="email"
					required
					onBlur={() => setEmailError(UserMethods.getEmailError(localUser))}
					errorText={emailError}
				/>
				<TextInput
					value={localUser.password ?? ""}
					onChange={(newValue) => updateUser("password", newValue)}
					name="password"
					labelText="Password"
					type="password"
					autoComplete="current-password"
					required
					onBlur={() => setPasswordError(UserMethods.getPasswordError(localUser, true))}
					errorText={passwordError}
				/>
			</Form>
		</AuthLayout>
	);
};

export default LoginPage;
