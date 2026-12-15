import { MongoClient } from "../clients/mongoClient";
import { RedisClient } from "../clients/redisClient";
import { DependencyInjectedClasses } from "./BaseController";

type DIConfig = {
	redis: { hostname: string; port: number; password: string };
	mongo: { url: string };
};

/** The Redis and Mongo settings every backend server reads from its environment. */
const configFromEnv = (): DIConfig => ({
	redis: {
		hostname: process.env.REDIS_HOSTNAME,
		port: parseInt(process.env.REDIS_PORT, 10),
		password: process.env.REDIS_PASSWORD,
	},
	mongo: {
		url: process.env.MONGO_URL,
	},
});

const getDIClasses = (config: DIConfig = configFromEnv()): DependencyInjectedClasses => {
	const redisClient = new RedisClient(config.redis.hostname, config.redis.port, config.redis.password);
	const mongoClient = new MongoClient(config.mongo.url);

	return {
		redisClient,
		mongoClient,
	};
};

export { getDIClasses };
