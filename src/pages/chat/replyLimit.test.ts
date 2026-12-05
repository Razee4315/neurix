import { describe, expect, it } from "vitest";
import { DESKTOP_REPLY_TOKENS, USUAL_REPLY_TOKENS, replyLimit } from "./replyLimit";

const DEFAULT = { max_tokens: 512 };
const TUTOR = { max_tokens: 768 };
const FRIEND = { max_tokens: 256, persona: {} };

describe("replyLimit: what it keeps", () => {
	it("uses the usual limit on a phone when nothing asks for more", () => {
		expect(replyLimit({ character: DEFAULT, settingsMax: 512, desktop: false })).toBe(USUAL_REPLY_TOKENS);
	});

	it("gives a computer at least the desktop floor", () => {
		expect(replyLimit({ character: DEFAULT, settingsMax: 512, desktop: true })).toBe(DESKTOP_REPLY_TOKENS);
	});

	it("lets Max Reply Length raise the limit for any non-friend character", () => {
		expect(replyLimit({ character: DEFAULT, settingsMax: 8192, desktop: true })).toBe(8192);
		expect(replyLimit({ character: TUTOR, settingsMax: 8192, desktop: false })).toBe(8192);
	});

	it("keeps a character that asks for more than Settings", () => {
		expect(replyLimit({ character: { max_tokens: 6144 }, settingsMax: 1024, desktop: false })).toBe(6144);
	});

	it("works before the characters have loaded", () => {
		expect(replyLimit({ character: null, settingsMax: 1024, desktop: false })).toBe(1024);
		expect(replyLimit({ character: undefined, settingsMax: undefined, desktop: false })).toBe(USUAL_REPLY_TOKENS);
	});

	it("gives a friend exactly its own length, whatever Settings say", () => {
		expect(replyLimit({ character: FRIEND, settingsMax: 8192, desktop: true })).toBe(256);
	});
});

describe("replyLimit: bugs it prevents", () => {
	// Before: on a computer the Default assistant got 2048 whatever Settings said,
	// so choosing 1024 changed nothing, and Settings were ignored for every
	// other preset (Tutor stayed at 768 with Max Reply Length at 8192).
	it("Settings apply to presets other than Default", () => {
		expect(replyLimit({ character: TUTOR, settingsMax: 4096, desktop: true })).toBe(4096);
	});

	// Before: 512 was bumped to 2048 on a computer but 544 stayed 544.
	it("is monotonic in the character's own length", () => {
		let last = 0;
		for (let n = 64; n <= 8192; n += 32) {
			const limit = replyLimit({ character: { max_tokens: n }, settingsMax: 512, desktop: true });
			expect(limit).toBeGreaterThanOrEqual(last);
			last = limit;
		}
	});

	it("never goes below what Settings ask for", () => {
		for (const settingsMax of [512, 1024, 2048, 4096, 8192]) {
			expect(replyLimit({ character: DEFAULT, settingsMax, desktop: false })).toBeGreaterThanOrEqual(settingsMax);
		}
	});
});
