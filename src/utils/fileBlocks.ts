/**
 * Files proposed in a reply. Small models write this far more reliably than
 * a JSON tool call: a line naming the file, then one code block. Nothing is
 * written from here; the chat shows each file for the user to approve.
 */

import { type Fence, closesFence, closingLine, nextFence, openingFence } from "./fences";

export interface ProposedFile {
	name: string;
	language: string;
	code: string;
	/** False when the reply stopped before the code block closed. */
	complete: boolean;
}

/** Added to the system prompt while Create mode is on. */
export const CREATE_INSTRUCTIONS = [
	"You can create files for the user. Write each file in exactly this format:",
	"",
	"File: index.html",
	"```html",
	"the complete file goes here",
	"```",
	"",
	"Always put the code fences around the file. Use short, simple file names.",
	"Keep CSS and JavaScript inside the HTML file unless asked otherwise.",
	"Write the whole file with real content, never placeholders. After the closing fence, add one short sentence.",
].join("\n");

/** Room for a whole page: the default reply length is too short for one. */
export const CREATE_MAX_TOKENS = 4096;

const NAMED_LINE = /^\W*(?:file(?:\s*name)?|path)\s*:\s*`?([^\s`*]+\.[a-z0-9]+)`?\W*$/i;
const BARE_NAME = /^\W*`?([\w./\\-]+\.[a-z0-9]+)`?\W*$/i;
const FENCE_NAME = /^[\w+-]*\s+([\w./\\-]+\.[a-z0-9]+)$/i;

/** A name for a code block the model left unnamed, by its language. */
const DEFAULT_NAMES: Record<string, string> = {
	html: "index.html",
	css: "style.css",
	js: "script.js",
	javascript: "script.js",
	ts: "script.ts",
	typescript: "script.ts",
	json: "data.json",
	md: "notes.md",
	markdown: "notes.md",
	txt: "notes.txt",
	text: "notes.txt",
	python: "main.py",
	py: "main.py",
	csv: "data.csv",
	svg: "image.svg",
};

/** A fence language for a file, from its extension. */
function languageOf(name: string): string {
	const extension = name.split(".").pop()?.toLowerCase() ?? "";
	return extension === "txt" ? "text" : extension;
}

/**
 * Small models often drop a code fence: "File: index.html" then the file with
 * none at all, or an opening fence that is never closed. Add what is missing
 * so the reply renders as code and can be approved. `finished` says the model
 * ended the reply itself; a page cut off before </html> by the length limit
 * keeps an open fence, which marks it unfinished.
 */
export function fenceBareFiles(text: string, finished = false): string {
	const lines = text.split("\n");
	const out: string[] = [];
	let fence: Fence | null = null;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		fence = nextFence(fence, line);
		const name = fence ? undefined : line.match(NAMED_LINE)?.[1];
		let next = i + 1;
		while (next < lines.length && lines[next].trim() === "") next++;
		// The next line is the open block's closing fence, or a fence of its own.
		const fenceNext =
			next < lines.length && (fence ? closesFence(lines[next], fence) : openingFence(lines[next]) !== null);
		if (!name || next === lines.length || fenceNext) {
			out.push(line);
			if (fence && /<\/html>/i.test(line) && !fenceNext) {
				out.push(closingLine(fence));
				fence = null;
			}
			continue;
		}

		const html = /\.html?$/i.test(name);
		const body: string[] = [];
		let closed = !html;
		for (; next < lines.length && !NAMED_LINE.test(lines[next]); next++) {
			body.push(lines[next]);
			if (html && /<\/html>/i.test(lines[next])) {
				closed = true;
				next++;
				break;
			}
		}
		while (body.length > 0 && body[body.length - 1].trim() === "") body.pop();
		const opener = `\`\`\`${languageOf(name)}`;
		out.push(line, opener, ...body, ...(closed ? ["```"] : []));
		i = next - 1;
		fence = closed ? null : openingFence(opener);
	}
	if (fence && finished) out.push(closingLine(fence));
	return out.join("\n");
}

/** A sensible name for saving a code block as a file. */
export function suggestedName(language: string): string {
	return DEFAULT_NAMES[language.trim().split(/\s+/)[0]?.toLowerCase()] ?? "code.txt";
}

export function isHtml(language: string): boolean {
	return /^(html?|xhtml)\b/i.test(language.trim());
}

/**
 * The files a reply proposes. With `fallback`, used in Create mode, a code
 * block with no name still counts when its language has an obvious one.
 */
export function extractFiles(text: string, fallback = false): ProposedFile[] {
	const lines = text.split("\n");
	const files: ProposedFile[] = [];
	const taken = new Set<string>();
	let previous = "";

	for (let i = 0; i < lines.length; i++) {
		const fence = openingFence(lines[i]);
		if (!fence) {
			const line = lines[i].trim();
			if (line) previous = line;
			continue;
		}

		const info = fence.info;
		const body: string[] = [];
		let complete = false;
		for (i += 1; i < lines.length; i++) {
			if (closesFence(lines[i], fence)) {
				complete = true;
				break;
			}
			body.push(lines[i]);
		}

		const language = info.split(/\s+/)[0] ?? "";
		const named = info.match(FENCE_NAME)?.[1] ?? previous.match(NAMED_LINE)?.[1] ?? previous.match(BARE_NAME)?.[1];
		const known = DEFAULT_NAMES[language.toLowerCase()];
		previous = "";
		const name = named ?? (fallback ? known : undefined);
		if (!name || taken.has(name.toLowerCase())) continue;
		taken.add(name.toLowerCase());
		files.push({ name, language, code: body.join("\n"), complete });
	}
	return files;
}
