import { describe, expect, it } from "vitest";
import { type InlineToken, isTableDivider, tokenizeInline } from "./markdownPatterns";

/** Run `fn` and return how long it took in milliseconds. */
const timed = (fn: () => void) => {
	const start = performance.now();
	fn();
	return performance.now() - start;
};

const text = (t: string): InlineToken => ({ kind: "text", text: t });
const math = (tex: string): InlineToken => ({ kind: "math", tex });

/** The formulas found anywhere in the tokens, in order. */
function formulas(tokens: InlineToken[]): string[] {
	return tokens.flatMap((t) => (t.kind === "math" ? [t.tex] : "children" in t ? formulas(t.children) : []));
}

/** What a reader sees, with formulas shown as $tex$ and code as `code`. */
function plain(tokens: InlineToken[]): string {
	return tokens
		.map((t) => {
			switch (t.kind) {
				case "text":
					return t.text;
				case "code":
					return `\`${t.text}\``;
				case "math":
					return `$${t.tex}$`;
				default:
					return plain(t.children);
			}
		})
		.join("");
}

describe("tokenizeInline", () => {
	it("still finds bold, italic, code and links", () => {
		expect(tokenizeInline("**b** and *i* and `c` and [docs](https://example.com/a)")).toEqual([
			{ kind: "bold", children: [text("b")] },
			text(" and "),
			{ kind: "italic", children: [text("i")] },
			text(" and "),
			{ kind: "code", text: "c" },
			text(" and "),
			{ kind: "link", url: "https://example.com/a", children: [text("docs")] },
		]);
	});

	it("keeps bold that contains a single star", () => {
		expect(tokenizeInline("**a*b**")).toEqual([{ kind: "bold", children: [text("a*b")] }]);
	});

	it("does not link non-https schemes", () => {
		expect(tokenizeInline("[x](javascript:alert(1))")).toEqual([text("[x](javascript:alert(1))")]);
	});

	it("draws formulas and leaves money alone", () => {
		expect(tokenizeInline("so $x^2$ costs $5 and $10")).toEqual([text("so "), math("x^2"), text(" costs $5 and $10")]);
		expect(formulas(tokenizeInline("from $5-$10, US$3"))).toEqual([]);
	});

	it("keeps code and math whole", () => {
		expect(tokenizeInline("`a*b` and `$HOME`")).toEqual([
			{ kind: "code", text: "a*b" },
			text(" and "),
			{ kind: "code", text: "$HOME" },
		]);
	});

	it("draws math inside bold, italic and link text", () => {
		expect(formulas(tokenizeInline("**Answer: $x = 5$**"))).toEqual(["x = 5"]);
		expect(formulas(tokenizeInline("*with $y$*"))).toEqual(["y"]);
		expect(formulas(tokenizeInline("[see $z$](https://example.com)"))).toEqual(["z"]);
	});

	it("nests emphasis a few levels and no deeper", () => {
		expect(tokenizeInline("**bold *and* italic**")).toEqual([
			{ kind: "bold", children: [text("bold "), { kind: "italic", children: [text("and")] }, text(" italic")] },
		]);
		// Link, bold, italic: the third level's own text is not looked into.
		const [link] = tokenizeInline("[**a *b **c** b* a**](https://example.com)");
		const depth = (t: InlineToken): number =>
			"children" in t ? 1 + Math.max(0, ...t.children.map(depth)) : 0;
		expect(depth(link)).toBeLessThanOrEqual(3);
	});

	it("drops the backslash of an escape", () => {
		expect(plain(tokenizeInline("It costs \\$5 and \\$10."))).toBe("It costs $5 and $10.");
		expect(plain(tokenizeInline("Use \\*args and \\*\\*kwargs"))).toBe("Use *args and **kwargs");
		expect(plain(tokenizeInline("a \\` b"))).toBe("a ` b");
	});

	it("keeps backslashes that escape nothing, and LaTeX delimiters", () => {
		expect(plain(tokenizeInline("C:\\Users\\me"))).toBe("C:\\Users\\me");
		expect(plain(tokenizeInline("\\(x^2\\) and \\[y\\]"))).toBe("\\(x^2\\) and \\[y\\]");
	});

	it("never shows its own placeholder characters", () => {
		expect(plain(tokenizeInline("a￾0￿b $x$"))).toBe("a0b $x$");
	});
});

describe("tokenizeInline, bugs it prevents", () => {
	it("keeps the stars of arithmetic", () => {
		expect(tokenizeInline("2 * 3 * 4 = 24")).toEqual([text("2 * 3 * 4 = 24")]);
	});

	it("does not pair stars inside two formulas as italics", () => {
		expect(formulas(tokenizeInline("where $z^*$ and $w^*$ are conjugates"))).toEqual(["z^*", "w^*"]);
		expect(formulas(tokenizeInline("so $a * b$ equals $b * a$"))).toEqual(["a * b", "b * a"]);
	});

	// The unbounded pattern took ~640 ms on 20k brackets and grows with the
	// square of the length, so 200k would take about a minute. Bounded it is
	// linear: well under a second locally, with room for slow CI runners.
	it("stays linear on a long line of brackets", () => {
		const line = "[".repeat(200_000);
		expect(timed(() => tokenizeInline(line))).toBeLessThan(5000);
	});

	it("draws $$...$$ inside a sentence as display math, not raw LaTeX", () => {
		const tokens = tokenizeInline("And a long equation: $$\\sum_{i=1}^{n} i$$ done");
		expect(tokens).toEqual([
			text("And a long equation: "),
			{ kind: "math", tex: "\\sum_{i=1}^{n} i", display: true },
			text(" done"),
		]);
		// A lone pair of dollars stays text.
		expect(tokenizeInline("costs $$ to run")).toEqual([text("costs $$ to run")]);
	});

	it("stays linear on long runs of double dollars", () => {
		expect(timed(() => tokenizeInline("$$x".repeat(50_000)))).toBeLessThan(2000);
	});

	it("stays linear on long runs of stars, backticks and dollars", () => {
		expect(timed(() => tokenizeInline("**x".repeat(50_000)))).toBeLessThan(2000);
		expect(timed(() => tokenizeInline("`x".repeat(100_000)))).toBeLessThan(2000);
		expect(timed(() => tokenizeInline("$x ".repeat(50_000)))).toBeLessThan(2000);
		expect(timed(() => tokenizeInline("\\*".repeat(100_000)))).toBeLessThan(2000);
	});
});

describe("isTableDivider", () => {
	it("recognises dividers", () => {
		expect(isTableDivider("|---|:---:|")).toBe(true);
		expect(isTableDivider("--- | ---")).toBe(true);
		expect(isTableDivider("not a divider")).toBe(false);
		expect(isTableDivider(undefined)).toBe(false);
	});

	it("rejects a huge line without scanning it", () => {
		const line = `${" ".repeat(200_000)}x`;
		expect(timed(() => isTableDivider(line))).toBeLessThan(50);
		expect(isTableDivider(line)).toBe(false);
	});
});
