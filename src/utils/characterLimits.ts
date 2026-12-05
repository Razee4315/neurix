/**
 * Limits for custom characters, shared by the editor and by import so the
 * two can never disagree. The backend keeps looser storage ceilings (it must
 * not truncate characters saved by older versions) but applies the same
 * reply-length clamp.
 */
export const LIMITS = {
	name: 32,
	description: 60,
	/** Above this, small models start to lose the thread. Warn, don't block. */
	promptSoft: 500,
	prompt: 2000,
	greeting: 140,
	starter: 80,
	starterCount: 4,
	maxTokensMin: 64,
	/** Matches the back end's MAX_REPLY_TOKENS. The engine still bounds each
	 *  reply by the room left in the context window after the prompt. */
	maxTokensMax: 8192,
} as const;

/**
 * The reply lengths the character editor's slider stops at. Spaced so the
 * short lengths most characters use get most of the track, which a phone
 * needs: a straight 64 to 8192 slider put everything up to 1024 in its
 * first eighth.
 */
export const REPLY_LENGTH_STEPS = [64, 128, 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096, 6144, 8192] as const;

/** The slider stop nearest to a stored length (the lower one on a tie). */
export function replyLengthStep(tokens: number): number {
	let best = 0;
	for (let i = 1; i < REPLY_LENGTH_STEPS.length; i++) {
		if (Math.abs(REPLY_LENGTH_STEPS[i] - tokens) < Math.abs(REPLY_LENGTH_STEPS[best] - tokens)) best = i;
	}
	return best;
}

/** Rough words for a token count (about three quarters of a word each). */
export function tokensToWords(tokens: number): number {
	return Math.round(tokens * 0.75);
}
