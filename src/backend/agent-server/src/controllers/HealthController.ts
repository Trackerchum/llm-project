import { Express } from "express";
import { Controller } from "./Controller";

export class HealthController extends Controller {
	setupRoutes = (app: Express) => {
		app.get(`${this.baseUrl}health`, (_req, res) => {
			res.json({ ok: true });
		});
	};
}
