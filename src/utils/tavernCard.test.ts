import { describe, expect, it } from "vitest";
import { LIMITS } from "./characterLimits";
import { SHARE_KIND, SHARE_VERSION, parseShared } from "./characterShare";
import { parseTavernCard } from "./tavernCard";

function card(maxTokens: unknown): string {
	return JSON.stringify({
		spec: "chara_card_v2",
		spec_version: "2.0",
		data: {
			name: "Writer",
			description: "",
			system_prompt: "Write long stories.",
			first_mes: "",
			extensions: { neurix: { max_tokens: maxTokens, temperature: 0.7, top_p: 0.9 } },
		},
	});
}

const length = (input: string) => {
	const r = parseTavernCard(input);
	return r.ok ? r.draft.max_tokens : null;
};

describe("tavern card reply length: current behaviour", () => {
	it("keeps a length inside the range", () => {
		expect(length(card(768))).toBe(768);
	});

	it("uses the default when the card has no usable length", () => {
		expect(length(card(undefined))).toBe(512);
		expect(length(card("long"))).toBe(512);
		expect(length(card(8))).toBe(512);
	});
});

describe("tavern card reply length: fixed bugs", () => {
	// Before: anything over 8192 silently became 512, while a Neurix share clamped it.
	it("clamps an oversized length the same way a Neurix share does", () => {
		const shared = parseShared(
			JSON.stringify({
				kind: SHARE_KIND,
				version: SHARE_VERSION,
				character: { name: "Writer", system_prompt: "x", icon: "person", temperature: 0.7, top_p: 0.9, max_tokens: 16384 },
			}),
		);
		expect(shared.ok && shared.draft.max_tokens).toBe(LIMITS.maxTokensMax);
		expect(length(card(16384))).toBe(LIMITS.maxTokensMax);
	});
});
