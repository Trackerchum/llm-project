import { createClient, RedisClientType } from "redis";
import { log, measure } from "../../logging";

export class RedisClient {
	private Client: RedisClientType;
	isConnected: boolean;

	constructor(host: string, port: number, password?: string) {
		this.Client = createClient({
			socket: {
				host: host,
				port: port,
				reconnectStrategy: (retries, cause) => {
					const message = cause?.message ?? "";
					const code =
						typeof cause === "object" && cause !== null && "code" in cause ? String(cause.code) : "";

					// Stop retries immediately for auth/config errors.
					if (
						message.includes("WRONGPASS") ||
						message.includes("NOAUTH") ||
						message.includes("invalid username-password pair") ||
						message.includes("ERR AUTH") ||
						code === "WRONGPASS"
					) {
						return new Error("Redis authentication failed. Check REDIS_PASSWORD.");
					}

					// Keep bounded retries for transient failures.
					if (retries >= 10) {
						return new Error("Redis reconnect retries exhausted.");
					}

					// Exponential backoff capped at 3s.
					const delayMs = Math.min(250 * 2 ** retries, 3000);
					return delayMs;
				},
			},
			password: password,
		});
		this.isConnected = false;

		this.Client.on("error", (err) => {
			log.error("Redis client error", {}, err);
		});
	}

	connect = async () => {
		await measure("RedisClient connect", () => this.Client.connect());
		this.isConnected = true;
	};

	destroy = async () => {
		// destroy() is synchronous: it closes the socket without waiting for pending replies.
		this.Client.destroy();
		this.isConnected = false;
	};

	set = (key: string, value: string) => {
		return measure("RedisClient set", () => this.Client.set(key, value));
	};

	get = (key: string) => {
		return measure("RedisClient get", () => this.Client.get(key));
	};

	/** Sets a key that Redis deletes `ttlSeconds` from now. */
	setWithExpiry = (key: string, value: string, ttlSeconds: number) => {
		return measure("RedisClient set EX", () =>
			this.Client.set(key, value, { expiration: { type: "EX", value: ttlSeconds } }),
		);
	};

	/** Reads a key and deletes it in one step, so of several callers racing for the same key only one gets its value. */
	take = (key: string): Promise<string | null> => {
		return measure("RedisClient getDel", async () => {
			const value = await this.Client.getDel(key);
			return typeof value === "string" ? value : null;
		});
	};

	delete = (key: string) => {
		return measure("RedisClient del", () => this.Client.del(key));
	};

	hashGet = (key: string, field: string): Promise<string | null> => {
		return measure("RedisClient hGet", async () => {
			const value = await this.Client.hGet(key, field);
			return typeof value === "string" ? value : null;
		});
	};

	/** The values of `fields` in a hash, in the same order; null for a field it does not have. */
	hashGetMany = (key: string, fields: string[]): Promise<Array<string | null>> => {
		return measure("RedisClient hmGet", async () => {
			if (fields.length === 0) {
				return [];
			}
			const values = await this.Client.hmGet(key, fields);
			return values.map((value) => (typeof value === "string" ? value : null));
		});
	};

	hashGetAll = (key: string): Promise<Record<string, string>> => {
		return measure("RedisClient hGetAll", () => this.Client.hGetAll(key));
	};

	/**
	 * Reads a whole hash and deletes it in one transaction, so of several callers racing for the same key only one
	 * gets its contents.
	 */
	hashTakeAll = (key: string): Promise<Record<string, string>> => {
		return measure("RedisClient hGetAll+del", async () => {
			const [fields] = await this.Client.multi().hGetAll(key).del(key).exec();
			return (fields ?? {}) as unknown as Record<string, string>;
		});
	};

	/** Sets one field of a hash and makes the whole key expire `ttlSeconds` from now, atomically. */
	hashSetWithExpiry = async (key: string, field: string, value: string, ttlSeconds: number) => {
		await measure("RedisClient hSet+expire", () =>
			this.Client.multi().hSet(key, field, value).expire(key, ttlSeconds).exec(),
		);
	};

	/** Sets several fields of a hash and makes the whole key expire `ttlSeconds` from now, atomically. */
	hashSetManyWithExpiry = async (key: string, values: Record<string, string>, ttlSeconds: number) => {
		await measure("RedisClient hSet+expire", () =>
			this.Client.multi().hSet(key, values).expire(key, ttlSeconds).exec(),
		);
	};

	hashDelete = (key: string, field: string) => {
		return measure("RedisClient hDel", () => this.Client.hDel(key, field));
	};

	expire = (key: string, ttlSeconds: number) => {
		return measure("RedisClient expire", () => this.Client.expire(key, ttlSeconds));
	};
}
