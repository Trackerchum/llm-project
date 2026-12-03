const cosineSimilarity = (a: number[], b: number[]): number => {
	let dot = 0;
	let normA = 0;
	let normB = 0;
	for (let i = 0; i < Math.min(a.length, b.length); i++) {
		dot += a[i] * b[i];
		normA += a[i] * a[i];
		normB += b[i] * b[i];
	}
	return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
};

/** The indexes of `scores`, best first. Ties keep their original order. */
const rankIndexes = (scores: number[]): number[] =>
	scores.map((_, index) => index).sort((a, b) => scores[b] - scores[a] || a - b);

/**
 * Reciprocal rank fusion: combines several rankings of the same items into one score per item. Each ranking adds
 * 1 / (k + position) for every item, so an item near the top of any ranking does well, without the rankings'
 * scores having to be comparable.
 */
const reciprocalRankFusion = (rankings: number[][], itemCount: number, k = 60): number[] => {
	const fused = new Array<number>(itemCount).fill(0);
	for (const ranking of rankings) {
		ranking.forEach((item, position) => {
			fused[item] += 1 / (k + position + 1);
		});
	}
	return fused;
};

export { cosineSimilarity, rankIndexes, reciprocalRankFusion };
