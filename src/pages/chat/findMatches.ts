/** One place a search matched: offsets into the original text, end exclusive. */
export interface FindMatch {
	start: number;
	end: number;
}

const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/**
 * Every place `query` occurs in `text`, ignoring case, at most `limit` of them.
 *
 * The search runs on the text itself rather than a lowercased copy, because
 * lowercasing can change a string's length ("İ" becomes two characters), and
 * offsets from the copy would point past the end of the text node they are
 * used on.
 */
export function findMatches(text: string, query: string, limit = Number.POSITIVE_INFINITY): FindMatch[] {
	const found: FindMatch[] = [];
	if (!query || limit <= 0) return found;
	const pattern = new RegExp(query.replace(SPECIAL, "\\$&"), "giu");
	for (const match of text.matchAll(pattern)) {
		const start = match.index ?? 0;
		found.push({ start, end: start + match[0].length });
		if (found.length >= limit) break;
	}
	return found;
}
