import { type Fence, closesFence, openingFence } from "./fences";

// The engine ends a reply at the model's end-of-turn token and never emits
// template tokens as text. These are a last line of defence for a model file
// whose vocabulary does not mark its template tokens as control tokens;
// anything from such a token onward is not part of the answer.
//
// Role labels ("User:", "Human:") are deliberately not treated as a stop:
// a script, an interview or a chat log legitimately contains those lines.
const TEMPLATE_TOKENS = [
	"<|im_start|>",
	"<|im_end|>",
	"<start_of_turn>",
	"<end_of_turn>",
	"<|eot_id|>",
	"<|start_header_id|>",
	"<|endoftext|>",
];

/** Inline code on one line, as the renderer reads it. */
const INLINE_CODE = /`[^`\n]{1,2000}`/g;

type Span = [start: number, end: number];

/**
 * Where the text is code: closed fenced blocks and inline code. A reply that
 * explains a chat template writes its tokens there, and they are part of the
 * answer. A fence still open at the end doesn't count: a token after it is
 * more likely a leak than an example.
 */
function codeSpans(text: string): Span[] {
	const spans: Span[] = [];
	let fence: Fence | null = null;
	let fenceStart = 0;
	let offset = 0;
	for (const line of text.split("\n")) {
		const end = offset + line.length;
		if (fence) {
			if (closesFence(line, fence)) {
				spans.push([fenceStart, end]);
				fence = null;
			}
		} else {
			fence = openingFence(line);
			if (fence) fenceStart = offset;
			else for (const code of line.matchAll(INLINE_CODE)) {
				const start = offset + (code.index ?? 0);
				spans.push([start, start + code[0].length]);
			}
		}
		offset = end + 1;
	}
	return spans;
}

export function cleanResponse(text: string): string {
	let cut = text.length;
	let spans: Span[] | null = null;
	for (const token of TEMPLATE_TOKENS) {
		for (let at = text.indexOf(token); at >= 0 && at < cut; at = text.indexOf(token, at + token.length)) {
			spans ??= codeSpans(text);
			if (!spans.some(([start, end]) => at >= start && at < end)) {
				cut = at;
				break;
			}
		}
	}
	return text.slice(0, cut).trim();
}
