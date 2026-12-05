/**
 * How many tokens one reply may use. A limit only cuts a reply short, so
 * every source can raise it and none can lower it: the character's own
 * length, Max Reply Length in Settings, and (on a computer) a floor that
 * leaves room for code and longer answers. A friend keeps exactly the
 * length its persona asks for, so it stays chatty instead of writing essays.
 * The engine still bounds each reply by the room left in the context window.
 */

/** The usual reply limit when nothing says otherwise. */
export const USUAL_REPLY_TOKENS = 512;
/** What a computer can comfortably write instead. */
export const DESKTOP_REPLY_TOKENS = 2048;

export interface ReplyLimitInput {
	/** The character answering, if one is known yet. */
	character: { max_tokens: number; persona?: unknown } | null | undefined;
	/** Max Reply Length from Settings. */
	settingsMax: number | null | undefined;
	desktop: boolean;
}

export function replyLimit({ character, settingsMax, desktop }: ReplyLimitInput): number {
	if (character?.persona) return character.max_tokens;
	return Math.max(
		character?.max_tokens ?? USUAL_REPLY_TOKENS,
		settingsMax ?? USUAL_REPLY_TOKENS,
		desktop ? DESKTOP_REPLY_TOKENS : 0,
	);
}
