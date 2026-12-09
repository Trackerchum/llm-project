import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { User, UserMethods } from "../../models/user";
import Form from "../../components/form/Form";
import TextInput from "../../components/form/textInput";
import AuthLayout from "../../components/authLayout";
import { Client } from "../../fetch";
import { Guid } from "../../helpers/Guid";
import { useNotifications } from "../../globalProvider";
import { useDocumentTitle } from "../../hooks";
import "./RegisterPage.scss";

const RegisterPage = () => {
	useDocumentTitle("Create an account");
	const navigate = useNavigate();
	const { addNotification } = useNotifications();

	const [user, setUser] = useState<User>(UserMethods.createWithDefaultProps(true));
	const [firstNameError, setFirstNameError] = useState<string>("");
	const [lastNameError, setLastNameError] = useState<string>("");
	const [emailError, setEmailError] = useState<string>("");
	const [passwordError, setPasswordError] = useState<string>("");
	const [confirmPasswordError, setConfirmPasswordError] = useState<string>("");
	const [loading, setLoading] = useState<boolean>(false);

	const client = new Client("/api/user");

	const updateUser = (propName: keyof User, newValue: string) => {
		const newUser = { ...user };
		newUser[propName] = newValue.trim();
		setUser(newUser);
	};

	const onSubmit = async () => {
		if (UserMethods.fieldsValidForRegister(user)) {
			setLoading(true);
			const postUser = { ...user };
			delete postUser.confirmPassword;

			const response = await client.post<User>("/register", postUser);

			if (!response.isError) {
				setLoading(false);
				addNotification({
					id: Guid.NewGuid(),
					text: `Account created. Log in to start using it.`,
					type: "Success",
				});
				navigate("/login");
			} else {
				addNotification({
					id: Guid.NewGuid(),
					text: `There was an issue creating your account: ${response.error.toString()}`,
					type: "Error",
				});
				setLoading(false);
			}
		}
	};

	return (
		<AuthLayout
			title="Create an account"
			subtitle="Save your chats and come back to them on any device. Chats you've already had here come with you."
			footer={
				<>
					Already have an account? <Link to="/login">Log in</Link>
				</>
			}
		>
			<Form
				submitText="Create account"
				onSubmit={onSubmit}
				submitDisabled={!UserMethods.fieldsValidForRegister(user)}
				loading={loading}
			>
				<div className="registerPage__names">
					<TextInput
						value={user.firstName ?? ""}
						onChange={(newValue: string) => updateUser("firstName", newValue)}
						name="firstName"
						labelText="First name"
						autoComplete="given-name"
						required
						onBlur={() => setFirstNameError(UserMethods.getFirstNameError(user))}
						errorText={firstNameError}
					/>
					<TextInput
						value={user.lastName ?? ""}
						onChange={(newValue: string) => updateUser("lastName", newValue)}
						name="lastName"
						labelText="Last name"
						autoComplete="family-name"
						required
						onBlur={() => setLastNameError(UserMethods.getLastNameError(user))}
						errorText={lastNameError}
					/>
				</div>
				<TextInput
					value={user.email}
					onChange={(newValue: string) => updateUser("email", newValue)}
					name="email"
					labelText="Email"
					type="email"
					autoComplete="email"
					required
					onBlur={() => setEmailError(UserMethods.getEmailError(user))}
					errorText={emailError}
				/>
				<TextInput
					value={user.password ?? ""}
					onChange={(newValue: string) => updateUser("password", newValue)}
					name="password"
					labelText="Password"
					type="password"
					autoComplete="new-password"
					hint="At least 7 characters, with an uppercase letter, a lowercase letter and a number."
					required
					onBlur={() => {
						setPasswordError(UserMethods.getPasswordError(user));
						if (user.confirmPassword) {
							setConfirmPasswordError(UserMethods.getConfirmPasswordError(user));
						}
					}}
					errorText={passwordError}
				/>
				<TextInput
					value={user.confirmPassword ?? ""}
					onChange={(newValue: string) => updateUser("confirmPassword", newValue)}
					name="confirmPassword"
					labelText="Confirm password"
					type="password"
					autoComplete="new-password"
					required
					onBlur={() => setConfirmPasswordError(UserMethods.getConfirmPasswordError(user))}
					errorText={confirmPasswordError}
				/>
			</Form>
		</AuthLayout>
	);
};

export default RegisterPage;
