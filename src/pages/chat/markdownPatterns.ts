/**
 * Patterns for the chat markdown renderer, kept apart from the component so
 * they can be tested.
 *
 * Text reaching these comes from the model and from imported backups, so
 * every quantifier is bounded: an unbounded one makes a long line of `[` or
 * spaces take quadratic time and freeze the UI. No lookbehind either: the
 * macOS build targets Safari 13, which can't parse it.
 */

/** Lines longer than this render as plain text. */
export const MAX_INLINE_LINE = 8000;

/** Longest line that can still be a table divider. */
const MAX_DIVIDER_LINE = 1000;

export const isTableDivider = (line: string | undefined) =>
	line !== undefined &&
	line.length <= MAX_DIVIDER_LINE &&
	/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

/* ── Inline ── */

export type InlineToken =
	| { kind: "text"; text: string }
	| { kind: "code"; text: string }
	| { kind: "math"; tex: string; display?: boolean }
	| { kind: "bold"; children: InlineToken[] }
	| { kind: "italic"; children: InlineToken[] }
	| { kind: "link"; url: string; children: InlineToken[] };

/**
 * Punctuation a backslash makes literal, as in CommonMark. Brackets and
 * parentheses are left out: `\(x\)` and `\[x\]` are LaTeX delimiters, and
 * dropping their backslashes would hide that they were ever math.
 */
const ESCAPABLE = new Set("!\"#$%&'*+,-./:;<=>?@\\^_`{|}~");

/** Inline code: one backtick each side, as models write it. */
const CODE = /`([^`\n]{1,2000})`/y;

/**
 * Inline math: `$x^2$`. Money ("$5 and $10") stays text: the formula can't
 * start or end with a space, and a digit can't follow the closing `$`.
 */
const MATH = /\$([^\s$][^$\n]{0,998}?[^\s\\$]|[^\s\\$])\$/y;
/** `$$...$$` inside a sentence, as models often write it: drawn as display math. */
const DISPLAY_MATH = /\$\$([^$\n]{1,2000}?)\$\$/y;
const NOT_MATH_BEFORE = /[\\$\w]/;
const NOT_MATH_AFTER = /[\d$]/;

/**
 * Bold, italic and https links, matched once code, math and escapes have been
 * set aside. Emphasis needs a non-space just inside each star, so the stars
 * of "2 * 3 * 4" stay stars. A link's address can't hold a set-aside piece.
 */
const EMPHASIS =
	/\*\*(\S(?:.{0,498}?\S)?)\*\*|\*([^\s*](?:.{0,498}?[^\s*])?)\*|\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)￾]{1,2048})\)/g;

/** Bold inside italic inside a link is as deep as it goes. */
const MAX_DEPTH = 3;

/** Code, math or an escaped character: kept whole while emphasis is found. */
type Piece = InlineToken;

/** Where a set-aside piece sat: U+FFFE, its index, U+FFFF. Both are
    noncharacters, never text, and removed from the input to be sure. */
const SLOT = /￾(\d+)￿/g;

/**
 * Split a line of model text into what the renderer draws. Escapes, inline
 * code and math are found first, so a `*` inside `$a * b$` or `a*b` can't
 * pair with another one as italics; emphasis is then found around them, and
 * math inside **bold** is still math.
 */
export function tokenizeInline(text: string): InlineToken[] {
	const source = text.replace(/[￾￿]/g, "");
	const pieces: Piece[] = [];
	let masked = "";
	let plainFrom = 0;

	const setAside = (at: number, raw: string, token: InlineToken) => {
		masked += `${source.slice(plainFrom, at)}￾${pieces.length}￿`;
		pieces.push(token);
		plainFrom = at + raw.length;
	};

	for (let i = 0; i < source.length; ) {
		const ch = source[i];
		if (ch === "\\" && ESCAPABLE.has(source[i + 1] ?? "")) {
			setAside(i, source.slice(i, i + 2), { kind: "text", text: source[i + 1] });
			i += 2;
			continue;
		}
		if (ch === "`") {
			CODE.lastIndex = i;
			const code = CODE.exec(source);
			if (code) {
				setAside(i, code[0], { kind: "code", text: code[1] });
				i += code[0].length;
				continue;
			}
		}
		if (ch === "$" && source[i + 1] === "$" && source[i - 1] !== "\\") {
			DISPLAY_MATH.lastIndex = i;
			const block = DISPLAY_MATH.exec(source);
			if (block?.[1].trim()) {
				setAside(i, block[0], { kind: "math", tex: block[1].trim(), display: true });
				i += block[0].length;
				continue;
			}
		}
		if (ch === "$" && !NOT_MATH_BEFORE.test(source[i - 1] ?? "")) {
			MATH.lastIndex = i;
			const math = MATH.exec(source);
			if (math && !NOT_MATH_AFTER.test(source[i + math[0].length] ?? "")) {
				setAside(i, math[0], { kind: "math", tex: math[1] });
				i += math[0].length;
				continue;
			}
		}
		i++;
	}
	masked += source.slice(plainFrom);
	return merge(emphasis(masked, pieces, 0));
}

/** Text with its slots put back as the pieces they stand for. */
function unmask(masked: string, pieces: Piece[]): InlineToken[] {
	const tokens: InlineToken[] = [];
	let last = 0;
	for (const slot of masked.matchAll(SLOT)) {
		const at = slot.index ?? 0;
		if (at > last) tokens.push({ kind: "text", text: masked.slice(last, at) });
		tokens.push(pieces[Number(slot[1])]);
		last = at + slot[0].length;
	}
	if (last < masked.length) tokens.push({ kind: "text", text: masked.slice(last) });
	return tokens;
}

function emphasis(masked: string, pieces: Piece[], depth: number): InlineToken[] {
	if (depth >= MAX_DEPTH) return unmask(masked, pieces);
	const tokens: InlineToken[] = [];
	let last = 0;
	for (const match of masked.matchAll(EMPHASIS)) {
		const at = match.index ?? 0;
		if (at > last) tokens.push(...unmask(masked.slice(last, at), pieces));
		const inner = (part: string) => merge(emphasis(part, pieces, depth + 1));
		if (match[1] !== undefined) tokens.push({ kind: "bold", children: inner(match[1]) });
		else if (match[2] !== undefined) tokens.push({ kind: "italic", children: inner(match[2]) });
		else tokens.push({ kind: "link", url: match[4], children: inner(match[3]) });
		last = at + match[0].length;
	}
	if (last < masked.length) tokens.push(...unmask(masked.slice(last), pieces));
	return tokens;
}

/** Neighbouring text tokens joined, so plain text stays one string. */
function merge(tokens: InlineToken[]): InlineToken[] {
	const out: InlineToken[] = [];
	for (const token of tokens) {
		const prev = out[out.length - 1];
		if (token.kind === "text" && prev?.kind === "text") out[out.length - 1] = { kind: "text", text: prev.text + token.text };
		else out.push(token);
	}
	return out;
}
