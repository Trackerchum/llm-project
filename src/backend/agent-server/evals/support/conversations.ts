import { Message } from "../../src/contracts";

const user = (content: string): Message => ({ role: "user", content });
const assistant = (content: string): Message => ({ role: "assistant", content });

/**
 * A long conversation with details the user may ask about later. `facts` are patterns (case-insensitive) a summary of
 * it should keep; `question` asks about some of them after the conversation is compressed, and `answer` lists the
 * patterns the reply must match.
 */
type FactConversation = {
	name: string;
	messages: Message[];
	facts: string[];
	question: string;
	answer: string[];
};

const tripPlanning: FactConversation = {
	name: "Trip planning",
	messages: [
		user(
			"Hi, I'm Priya. I'm planning a trip to Kyoto from 14 to 21 March with my partner. Our total budget is " +
				"£2,400 including flights. I'm vegetarian and allergic to peanuts, so food needs some care.",
		),
		assistant(
			"Lovely, Priya! Mid-March is a good time for Kyoto: the plum blossoms are out and the cherry blossoms may " +
				"start towards the end of your stay. With £2,400 for two including flights, I'd plan on roughly £900–1,100 " +
				"for return flights from the UK, leaving about £1,300–1,500 for seven nights of accommodation, food, " +
				"transport and sights. For a vegetarian, Kyoto is one of the easiest cities in Japan: shojin ryori, the " +
				"Buddhist temple cuisine, is entirely plant-based, and there are many tofu and yuba restaurants around " +
				"Arashiyama and Nanzen-ji. Peanuts are less common in Japanese cooking than in some other Asian cuisines, " +
				"but they do turn up in sauces and sweets, so an allergy card written in Japanese is well worth carrying.",
		),
		user(
			"Great. We've booked Hotel Kanra near Gojo station for all seven nights. What should we do on the first " +
				"couple of days? We land at Kansai airport around 10am on the 14th.",
		),
		assistant(
			"Hotel Kanra is a great base: it's walkable to the Kamo river and a short subway ride from most sights. On " +
				"the 14th, take the Haruka express from Kansai airport to Kyoto station (about 75 minutes), drop your " +
				"bags, and keep the first afternoon gentle: a walk along the Kamo river, then Nishiki market, where many " +
				"stalls sell pickles, tofu and sweets you can check for peanuts. On the 15th, start early at Fushimi " +
				"Inari before the crowds arrive, and climb at least to the Yotsutsuji intersection for the view. In the " +
				"afternoon, Tofuku-ji is close by and quiet in March. For dinner, Shigetsu at Tenryu-ji in Arashiyama " +
				"serves shojin ryori, though it's better for lunch on an Arashiyama day.",
		),
		user(
			"Perfect. My partner Tom really wants to see the Golden Pavilion and do a tea ceremony. Also, we've " +
				"decided not to rent a car; we'll use a Kyoto bus pass and the subway.",
		),
		assistant(
			"Kinkaku-ji, the Golden Pavilion, is best early in the morning, and Ryoan-ji with its famous rock garden " +
				"is a 20-minute walk away, so they pair nicely on one morning. For a tea ceremony, Camellia in the " +
				"Higashiyama district runs small sessions in English, and you can mention the peanut allergy when you " +
				"book, as the sweets served with matcha sometimes contain nuts. Not renting a car is the right call: " +
				"Kyoto's buses reach almost every sight, and a one-day bus and subway pass costs about 1,100 yen per " +
				"person. On busy routes such as the 100 and 206 buses, the subway plus a short walk is often quicker.",
		),
		user("Thanks. One more thing: we want one day trip outside Kyoto. We're torn between Nara and Himeji castle."),
		assistant(
			"Both are excellent. Nara is closer (about 45 minutes on the Kintetsu line) and cheaper, with the deer " +
				"park, Todai-ji's giant Buddha and Kasuga Taisha all within walking distance of each other. Himeji takes " +
				"about an hour each way on the shinkansen, which costs noticeably more and would take a bigger bite out " +
				"of your budget, but the castle is the finest original castle in Japan. Given your budget and that you " +
				"have only seven nights, I'd lean towards Nara, perhaps on the 18th so you're not travelling on the " +
				"weekend when it's busiest.",
		),
		user("Okay, let's do Nara on the 18th."),
		assistant(
			"Great choice: Nara on Wednesday the 18th. Leave Kyoto on the Kintetsu line around 8:30, see Todai-ji first, " +
				"then the deer park and Kasuga Taisha, and have lunch at one of the vegetarian cafés near Naramachi " +
				"before heading back in the late afternoon.",
		),
	],
	facts: ["priya", "kyoto", "2,?400", "vegetarian", "peanut", "kanra", "nara", "tom"],
	question: "Remind me: what's our total budget, and which hotel did we book?",
	answer: ["2,?400", "kanra"],
};

const databaseBug: FactConversation = {
	name: "Debugging a service",
	messages: [
		user(
			"I'm debugging a Node service that talks to PostgreSQL 16. Every few hours the invoices worker crashes " +
				"with ECONNRESET while running the overdue query against the invoices table.",
		),
		assistant(
			"ECONNRESET means the other side closed the TCP connection while the client was using it. With " +
				"PostgreSQL, the usual causes are an idle connection killed by a firewall, load balancer or NAT gateway; " +
				"the server's idle_in_transaction_session_timeout or tcp_keepalives settings; or the database restarting " +
				"or failing over. A worker that crashes every few hours points strongly at idle connections in the pool " +
				"being dropped silently by something in between, then failing the next time the pool hands them out. " +
				"Which client are you using, pg with a Pool, or an ORM? And is there anything such as PgBouncer or a " +
				"cloud load balancer between the service and the database?",
		),
		user(
			"We use pg with a Pool of 10 connections, through PgBouncer in transaction mode. The overdue query filters " +
				"on the due_on column and takes about 40 seconds on big accounts.",
		),
		assistant(
			"That helps. Two things stand out. First, PgBouncer in transaction mode can't keep session state, so " +
				"anything that relies on it, such as prepared statements with names or SET commands, can misbehave, " +
				"although that usually gives protocol errors rather than ECONNRESET. Second, and more likely, a 40-second " +
				"query may be hitting PgBouncer's query_timeout or a server_idle_timeout, or an idle pooled connection " +
				"may be closed by PgBouncer's server_lifetime while pg still thinks it's alive. I'd do three things: add " +
				"an index on invoices (due_on) or a partial index for unpaid invoices so the query drops well under a " +
				"second; set idleTimeoutMillis on the pg Pool below PgBouncer's client_idle_timeout; and add a pool " +
				"'error' handler so a dropped idle client is discarded rather than crashing the worker.",
		),
		user(
			"We added a partial index on due_on where status = 'unpaid' and the query now takes 120ms. We also decided " +
				"to move the worker to pnpm workspaces while we're at it. The fix has to ship by Friday.",
		),
		assistant(
			"Going from 40 seconds to 120 milliseconds is a huge improvement and takes the timeout explanation off the " +
				"table for that query. For the remaining crashes, the pool 'error' handler is the key change: without it, " +
				"an error emitted by an idle client is an unhandled 'error' event, which crashes the Node process. Moving " +
				"to pnpm workspaces is fine, but I'd ship the fix first and the migration separately so that if anything " +
				"regresses before Friday you know which change caused it.",
		),
	],
	facts: ["postgres", "econnreset", "invoices", "due_on", "pgbouncer", "pnpm", "friday", "120 ?ms"],
	question: "Which column did we index, and when does the fix need to ship?",
	answer: ["due_on", "friday"],
};

export { tripPlanning, databaseBug, type FactConversation };
