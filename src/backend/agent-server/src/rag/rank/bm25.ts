const STOPWORDS = new Set(
	(
		"a an and are as at be been but by can did do does for from had has have how i if in into is it its me my " +
		"of on or our so than that the their them then there these they this to was we were what when where which " +
		"who whom why will with would you your about after all also any before between both could each more most " +
		"other over same should some such through under up very just not no nor only own too s t"
	).split(" "),
);

const SPLIT = new RegExp("[^\\p{L}\\p{N}]+", "u");

/** Lower-cased words and numbers, without stopwords. */
const tokenize = (text: string): string[] =>
	text
		.toLowerCase()
		.split(SPLIT)
		.filter((token) => token && !STOPWORDS.has(token));

/**
 * Scores each document against the query with Okapi BM25: rewards documents that contain the query's words, more
 * so for words that are rare across the documents, with diminishing returns for repeats and a penalty for length.
 */
const bm25Scores = (query: string, documents: string[], k1 = 1.2, b = 0.75): number[] => {
	const queryTerms = [...new Set(tokenize(query))];
	const docs = documents.map(tokenize);
	if (!queryTerms.length || !docs.length) {
		return documents.map(() => 0);
	}

	const averageLength = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length || 1;
	const documentFrequency = new Map<string, number>();
	for (const doc of docs) {
		for (const term of new Set(doc)) {
			documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
		}
	}

	return docs.map((doc) => {
		const termFrequency = new Map<string, number>();
		for (const term of doc) {
			termFrequency.set(term, (termFrequency.get(term) ?? 0) + 1);
		}
		return queryTerms.reduce((score, term) => {
			const frequency = termFrequency.get(term) ?? 0;
			if (!frequency) {
				return score;
			}
			const df = documentFrequency.get(term) ?? 0;
			const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
			return score + (idf * frequency * (k1 + 1)) / (frequency + k1 * (1 - b + (b * doc.length) / averageLength));
		}, 0);
	});
};

export { bm25Scores, tokenize };
