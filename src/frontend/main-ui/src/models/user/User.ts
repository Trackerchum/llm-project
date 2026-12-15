// dry-ignore: mirrors the backend's User model (@Shared/models/user); frontend and backend share no code.
export interface User {
	id?: string;
	firstName?: string;
	lastName?: string;
	email: string;
	password?: string;
	confirmPassword?: string;
	token?: string;
}
