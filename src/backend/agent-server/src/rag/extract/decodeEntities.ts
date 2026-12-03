const NAMED_ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ndash: "–",
	mdash: "—",
	hellip: "…",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
	laquo: "«",
	raquo: "»",
	bull: "•",
	middot: "·",
	copy: "©",
	reg: "®",
	trade: "™",
	deg: "°",
	plusmn: "±",
	times: "×",
	divide: "÷",
	euro: "€",
	pound: "£",
	yen: "¥",
	cent: "¢",
	sect: "§",
	para: "¶",
	frac12: "½",
	frac14: "¼",
	frac34: "¾",
	eacute: "é",
	egrave: "è",
	aacute: "á",
	agrave: "à",
	iacute: "í",
	oacute: "ó",
	uacute: "ú",
	ntilde: "ñ",
	ccedil: "ç",
	auml: "ä",
	ouml: "ö",
	uuml: "ü",
	szlig: "ß",
	thinsp: " ",
	ensp: " ",
	emsp: " ",
	zwj: "",
	zwnj: "",
	shy: "",
};

const fromCodePoint = (codePoint: number, original: string): string =>
	Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : original;

/** Decodes HTML character references: numeric ones and the common named ones. Unknown names are left as they are. */
const decodeEntities = (value: string): string =>
	value.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, entity: string) => {
		if (entity[0] === "#") {
			const isHex = entity[1] === "x" || entity[1] === "X";
			return fromCodePoint(parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10), match);
		}
		return NAMED_ENTITIES[entity] ?? NAMED_ENTITIES[entity.toLowerCase()] ?? match;
	});

export { decodeEntities };
