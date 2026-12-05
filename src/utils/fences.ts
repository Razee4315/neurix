/**
 * Code fences, read the way CommonMark reads them, so the renderer, the
 * streaming splitter and Create mode all agree on where a code block ends.
 *
 * A fence is three or more backticks or tildes. It closes only on a line of
 * the same character, at least as long, with nothing after it. So a README
 * fenced with ```` can hold ``` blocks, and "```python" never closes a block.
 * Leading spaces are allowed at any depth, as models indent code in lists.
 */

export interface Fence {
	char: "`" | "~";
	length: number;
	/** What follows the opening run, such as "html" or "html index.html". */
	info: string;
}

const OPENING = /^\s*(`{3,}|~{3,})(.*)$/;
const CLOSING = /^\s*(`{3,}|~{3,})\s*$/;

/** The fence this line opens, or null when it opens none. */
export function openingFence(line: string): Fence | null {
	const match = line.match(OPENING);
	if (!match) return null;
	const [, run, rest] = match;
	const char = run[0] as Fence["char"];
	// A backtick fence's info string can't hold a backtick: "```x```" is inline code.
	if (char === "`" && rest.includes("`")) return null;
	return { char, length: run.length, info: rest.trim() };
}

/** Whether this line closes `fence`. */
export function closesFence(line: string, fence: Fence): boolean {
	const match = line.match(CLOSING);
	return match !== null && match[1][0] === fence.char && match[1].length >= fence.length;
}

/** The line that closes `fence`. */
export function closingLine(fence: Fence): string {
	return fence.char.repeat(fence.length);
}

/**
 * The fence still open after `line`, given the one open before it: the line
 * either opens a fence, closes the open one, or leaves things as they were.
 */
export function nextFence(open: Fence | null, line: string): Fence | null {
	if (open) return closesFence(line, open) ? null : open;
	return openingFence(line);
}
