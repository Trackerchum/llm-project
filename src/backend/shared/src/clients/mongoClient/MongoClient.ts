import {
	Collection,
	Db,
	Document,
	Filter,
	MongoClient as MongoNativeClient,
	OptionalUnlessRequiredId,
	UpdateFilter,
	UpdateOptions,
} from "mongodb";
import { measure } from "../../logging";

export class MongoClient {
	private Client: MongoNativeClient;
	private database: Db | null;
	private connectionString: string;
	private defaultDbName?: string;
	private chatHistoryCollectionName = "chatHistories";
	private chatImageCollectionName = "chatImages";
	private chatArchiveCollectionName = "chatArchives";
	#isConnected: boolean;

	constructor(url: string, defaultDbName?: string) {
		this.connectionString = url;
		this.Client = new MongoNativeClient(url);
		this.database = null;
		this.defaultDbName = defaultDbName;
		this.#isConnected = false;
	}

	getChatHistoryCollectionName = () => this.chatHistoryCollectionName;

	getChatImageCollectionName = () => this.chatImageCollectionName;

	getChatArchiveCollectionName = () => this.chatArchiveCollectionName;

	isConnected = (): boolean => this.#isConnected;

	connect = async () => {
		await measure("MongoClient connect", () => this.Client.connect());
		const db = this.getDatabase();
		await measure("MongoClient ping", () => db.command({ ping: 1 }));
		this.#isConnected = true;
	};

	destroy = async () => {
		await measure("MongoClient close", () => this.Client.close());
		this.database = null;
		this.#isConnected = false;
	};

	// Convenience method similar to Redis set/get for key-value style storage.
	set = async <T>(collectionName: string, key: string, value: T) =>
		this.measureOn(collectionName, "set", (collection: Collection<{ _id: string; value: T }>) =>
			collection.updateOne({ _id: key }, { $set: { value } }, { upsert: true }),
		);

	get = async <T>(collectionName: string, key: string): Promise<T | null> => {
		const document = await this.measureOn(
			collectionName,
			"get",
			(collection: Collection<{ _id: string; value: T }>) => collection.findOne({ _id: key }),
		);
		return document?.value ?? null;
	};

	insertOne = <T extends Document>(collectionName: string, document: OptionalUnlessRequiredId<T>) =>
		this.measureOn(collectionName, "insertOne", (collection: Collection<T>) => collection.insertOne(document));

	findOne = <T extends Document>(collectionName: string, filter: Filter<T>) =>
		this.measureOn(collectionName, "findOne", (collection: Collection<T>) => collection.findOne(filter));

	find = <T extends Document>(collectionName: string, filter: Filter<T>) =>
		this.measureOn(collectionName, "find", (collection: Collection<T>) => collection.find(filter).toArray());

	updateOne = <T extends Document>(
		collectionName: string,
		filter: Filter<T>,
		update: UpdateFilter<T>,
		options?: UpdateOptions,
	) =>
		this.measureOn(collectionName, "updateOne", (collection: Collection<T>) =>
			collection.updateOne(filter, update, options),
		);

	deleteOne = <T extends Document>(collectionName: string, filter: Filter<T>) =>
		this.measureOn(collectionName, "deleteOne", (collection: Collection<T>) => collection.deleteOne(filter));

	deleteMany = <T extends Document>(collectionName: string, filter: Filter<T>) =>
		this.measureOn(collectionName, "deleteMany", (collection: Collection<T>) => collection.deleteMany(filter));

	/** Runs `operation` on a collection, measured as "MongoClient <name>". */
	private measureOn = <T extends Document, R>(
		collectionName: string,
		name: string,
		operation: (collection: Collection<T>) => Promise<R>,
	): Promise<R> => {
		const collection = this.getDatabase().collection<T>(collectionName);
		return measure(`MongoClient ${name}`, () => operation(collection));
	};

	private getDatabase = (): Db => {
		if (this.database) {
			return this.database;
		}

		const dbName = this.resolveDbName();
		this.database = this.Client.db(dbName);
		return this.database;
	};

	private resolveDbName = (): string => {
		if (this.defaultDbName) {
			return this.defaultDbName;
		}

		const path = new URL(this.connectionString).pathname.replace("/", "");
		if (!path) {
			throw new Error(
				"Mongo database name is missing. Set it in MONGO_URL or pass defaultDbName to MongoClient.",
			);
		}

		return path;
	};
}
