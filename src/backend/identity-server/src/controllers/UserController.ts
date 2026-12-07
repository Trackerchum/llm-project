import { Express } from "express";
import { BaseController } from "@Shared/controllers/BaseController";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { User, UserMethods } from "@Shared/models/user";
import { randomUUID } from "node:crypto";
import { issueRefreshToken, revokeRefreshToken, takeRefreshToken } from "../refreshTokens";

export class UserController extends BaseController {
	constructor(baseUrl: string) {
		super(baseUrl);
	}

	createUserToken = (user: User) =>
		jwt.sign(
			{
				id: user.id,
				email: user.email,
				firstName: user.firstName,
				lastName: user.lastName,
			},
			process.env.JWT_KEY,
			{
				expiresIn: "2h",
			},
		);

	setupRoutes = (app: Express) => {
		app.post(`${this.baseUrl}/register`, async (req, res) => {
			try {
				const user: User = req.body;
				if (!user) {
					return res.status(500).send("There was a problem registering new user: request body was null");
				}

				if (!UserMethods.fieldsValidForRegister(user)) {
					return res.status(400).send("All input is required");
				}

				const userExists = !!(await this.getUser(user.email));

				if (userExists) {
					return res.status(409).send("User Already Exist. Please Login");
				}

				const encryptedPassword = await bcrypt.hash(user.password, 10);

				const response = await this.redisClient.set(
					user.email,
					JSON.stringify({
						id: randomUUID(),
						firstName: user.firstName,
						lastName: user.lastName,
						email: user.email,
						password: encryptedPassword,
					}),
				);

				if (response !== "OK") {
					return res.status(500).send("There was a problem saving new user");
				}

				return res.status(201).send("User successfully created.");
			} catch (err) {
				return res.status(500).send(`There was a problem registering new user. ${err}`);
			}
		});

		app.post(`${this.baseUrl}/login`, async (req, res) => {
			try {
				const reqUser: User = req.body;

				if (!reqUser) {
					return res.status(500).send("There was a problem signing in: request body was null");
				}

				if (!UserMethods.fieldsValidForLogin(reqUser)) {
					return res.status(400).send("All input is required");
				}

				const user = await this.getUser(reqUser.email);

				if (user && (await bcrypt.compare(reqUser.password, user.password))) {
					await issueRefreshToken(this.redisClient, req, res, user.email);
					user.token = this.createUserToken(user);

					return res.status(200).json(UserMethods.returnToBrowser(user));
				}
				return res.status(401).send("Invalid Credentials");
			} catch (err) {
				return res.status(500).send(`There was a problem signing in. ${err}`);
			}
		});

		// Swaps the refresh token cookie for a new access token (and a new refresh token), so a signed-in user stays
		// signed in after their access token expires. A 401 means they have to sign in again.
		app.post(`${this.baseUrl}/refresh`, async (req, res) => {
			try {
				const email = await takeRefreshToken(this.redisClient, req);
				const user = email ? await this.getUser(email) : null;

				// The cookie is left alone: when two tabs refresh at once, the one that loses the race must not clear the
				// new cookie the other has just been given. A used or unknown token is useless anyway.
				if (!user) {
					return res.status(401).send("Your session has expired. Please log in again.");
				}

				await issueRefreshToken(this.redisClient, req, res, user.email);
				user.token = this.createUserToken(user);

				return res.status(200).json(UserMethods.returnToBrowser(user));
			} catch (err) {
				return res.status(500).send(`There was a problem refreshing the session. ${err}`);
			}
		});

		app.post(`${this.baseUrl}/logout`, async (req, res) => {
			try {
				await revokeRefreshToken(this.redisClient, req, res);
				return res.status(204).end();
			} catch (err) {
				return res.status(500).send(`There was a problem signing out. ${err}`);
			}
		});
	};
}
