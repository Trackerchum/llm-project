import { Express } from "express";

export abstract class Controller {
	baseUrl: string;

	constructor(baseUrl: string) {
		this.baseUrl = baseUrl;
	}

	abstract setupRoutes: (app: Express) => void;
}
