import { describe, expect, it } from "vitest";
import { findMatches } from "./findMatches";

describe("findMatches", () => {
	it("finds every match, ignoring case", () => {
		expect(findMatches("Hello hello HELLO", "hello")).toEqual([
			{ start: 0, end: 5 },
			{ start: 6, end: 11 },
			{ start: 12, end: 17 },
		]);
	});

	it("treats the query as plain text, not a pattern", () => {
		expect(findMatches("a.b axb (x) a+b", "a.b")).toEqual([{ start: 0, end: 3 }]);
		expect(findMatches("f(x) and $5", "(x)")).toEqual([{ start: 1, end: 4 }]);
		expect(findMatches("cost $5", "$5")).toEqual([{ start: 5, end: 7 }]);
	});

	it("stops at the limit and finds nothing for an empty query", () => {
		expect(findMatches("aaaa", "a", 2)).toHaveLength(2);
		expect(findMatches("text", "")).toEqual([]);
	});

	it("does not overlap matches", () => {
		expect(findMatches("aaaa", "aa")).toEqual([
			{ start: 0, end: 2 },
			{ start: 2, end: 4 },
		]);
	});
});

describe("findMatches, bugs it prevents", () => {
	// Offsets from a lowercased copy drifted here, and setEnd past the end of
	// the text node threw IndexSizeError, taking the app to its error screen.
	it("gives offsets into the original text when lowercasing changes its length", () => {
		const text = "İstanbul x";
		expect(findMatches(text, "x")).toEqual([{ start: 9, end: 10 }]);
	});

	it("reports the matched text where it really is", () => {
		const text = "İİİ hello";
		const [m] = findMatches(text, "HELLO");
		expect(text.slice(m.start, m.end)).toBe("hello");
	});
});
