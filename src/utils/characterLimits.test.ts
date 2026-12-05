import { describe, expect, it } from "vitest";
import { LIMITS, REPLY_LENGTH_STEPS, replyLengthStep, tokensToWords } from "./characterLimits";

describe("reply length slider: current behaviour", () => {
	it("runs from the smallest to the largest length the backend accepts", () => {
		expect(REPLY_LENGTH_STEPS[0]).toBe(LIMITS.maxTokensMin);
		expect(REPLY_LENGTH_STEPS[REPLY_LENGTH_STEPS.length - 1]).toBe(LIMITS.maxTokensMax);
	});

	it("stops are strictly increasing", () => {
		for (let i = 1; i < REPLY_LENGTH_STEPS.length; i++) {
			expect(REPLY_LENGTH_STEPS[i]).toBeGreaterThan(REPLY_LENGTH_STEPS[i - 1]);
		}
	});

	it("shows a stored length at its own stop, or the nearest one", () => {
		expect(REPLY_LENGTH_STEPS[replyLengthStep(512)]).toBe(512);
		expect(REPLY_LENGTH_STEPS[replyLengthStep(700)]).toBe(768);
		expect(REPLY_LENGTH_STEPS[replyLengthStep(100_000)]).toBe(8192);
		expect(REPLY_LENGTH_STEPS[replyLengthStep(1)]).toBe(64);
	});

	it("estimates about three quarters of a word per token", () => {
		expect(tokensToWords(512)).toBe(384);
	});
});

describe("reply length slider: fixed bugs", () => {
	// Before: a linear 64 to 8192 slider (step 32) put every length up to 1024
	// in its first 12%, too fine to hit on a phone.
	it("gives the lengths up to 1024 at least half of the track", () => {
		const upTo1024 = REPLY_LENGTH_STEPS.filter((n) => n <= 1024).length;
		expect(upTo1024 / REPLY_LENGTH_STEPS.length).toBeGreaterThanOrEqual(0.5);
	});
});
