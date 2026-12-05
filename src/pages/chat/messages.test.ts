import { describe, expect, it } from "vitest";
import {
	buildHistory,
	createMessage,
	fromStored,
	plainEarlierReplies,
	spokenByAnother,
	generateTitle,
	persistable,
	pinnedTitle,
	reinsertMessage,
	toConversation,
	toStored,
	wasCutShort,
} from "./messages";

const u = (t: string) => createMessage("user", t);
const a = (t: string) => createMessage("ai", t);
const e = (t: string) => createMessage("error", t);

describe("buildHistory", () => {
	it("pairs alternating messages", () => {
		expect(buildHistory([u("q1"), a("a1"), u("q2"), a("a2")])).toEqual([
			{ user: "q1", assistant: "a1" },
			{ user: "q2", assistant: "a2" },
		]);
	});

	it("keeps later pairs when a reply was deleted", () => {
		// q1's reply was deleted; index-based pairing used to drop q2/a2 too.
		expect(buildHistory([u("q1"), u("q2"), a("a2"), u("q3"), a("a3")])).toEqual([
			{ user: "q2", assistant: "a2" },
			{ user: "q3", assistant: "a3" },
		]);
	});

	it("keeps later pairs when a user message was deleted", () => {
		expect(buildHistory([a("orphan"), u("q2"), a("a2")])).toEqual([
			{ user: "q2", assistant: "a2" },
		]);
	});

	it("ignores error notices", () => {
		expect(buildHistory([u("q1"), e("boom"), u("q2"), a("a2")])).toEqual([
			{ user: "q2", assistant: "a2" },
		]);
	});

	it("skips a trailing user message with no reply", () => {
		expect(buildHistory([u("q1"), a("a1"), u("q2")])).toEqual([{ user: "q1", assistant: "a1" }]);
	});
});

describe("storage mapping", () => {
	it("never persists error notices", () => {
		const stored = toStored([u("q"), e("failed"), a("ok")]);
		expect(stored.map((m) => m.role)).toEqual(["user", "assistant"]);
		expect(persistable([e("x")])).toHaveLength(0);
	});

	it("preserves message timestamps through a round trip", () => {
		const original = [
			{ role: "user" as const, content: "hi", timestamp: "2026-01-01T10:00:00.000Z" },
			{ role: "assistant" as const, content: "hello", timestamp: "2026-01-01T10:00:05.000Z" },
		];
		expect(toStored(fromStored(original))).toEqual(original);
	});

	it("keeps a reply's reasoning, and only when there is some", () => {
		const stored = toStored([u("q"), createMessage("ai", "4", { reasoning: "2 + 2" }), u("q2"), a("ok")]);
		expect(stored[1].reasoning).toBe("2 + 2");
		expect("reasoning" in stored[3]).toBe(false);
		expect(fromStored(stored)[1].reasoning).toBe("2 + 2");
	});

	it("never sends reasoning back to the model", () => {
		const history = buildHistory([u("q"), createMessage("ai", "4", { reasoning: "2 + 2" })]);
		expect(history).toEqual([{ user: "q", assistant: "4" }]);
	});

	it("records the real model id", () => {
		const conv = toConversation([u("q"), a("r")], {
			id: "c1",
			modelId: "qwen-3.5-2b",
			modelName: "Qwen 3.5 2B",
		});
		expect(conv.model_id).toBe("qwen-3.5-2b");
		expect(conv.title).toBe("q");
	});
});

describe("generateTitle", () => {
	it("uses short prompts whole", () => {
		expect(generateTitle([u("Hello there")])).toBe("Hello there");
	});

	it("cuts long prompts at a word boundary", () => {
		const title = generateTitle([u("word ".repeat(30))]);
		expect(title.endsWith("...")).toBe(true);
		expect(title.length).toBeLessThanOrEqual(53);
	});

	it("falls back when there is no user message", () => {
		expect(generateTitle([a("hi")])).toBe("Chat");
	});
});

describe("saved reply details", () => {
	it("keeps what a reply looked at and how it ended", () => {
		const reply = createMessage("ai", "text", { sources: ["budget.md"], stopReason: "length" });
		const stored = toStored([createMessage("user", "q"), reply]);
		expect(stored[1].sources).toEqual(["budget.md"]);
		expect(stored[1].stop_reason).toBe("length");
		const back = fromStored(stored)[1];
		expect(back.sources).toEqual(["budget.md"]);
		expect(back.stopReason).toBe("length");
	});

	it("leaves plain replies plain", () => {
		const stored = toStored([createMessage("user", "q"), createMessage("ai", "text")]);
		expect(stored[1]).not.toHaveProperty("sources");
		expect(stored[1]).not.toHaveProperty("stop_reason");
	});
});

describe("plainEarlierReplies", () => {
	it("takes emojis out of another character's replies only", () => {
		const theirs = createMessage("ai", "oh wow 😂 tea is great 🍵", { characterId: "a" });
		const mine = createMessage("ai", "nice 😊", { characterId: "b" });
		const [first, second] = plainEarlierReplies([theirs, mine], "b");
		expect(first.text).toBe("oh wow tea is great");
		expect(second.text).toBe("nice 😊");
	});

	it("leaves what was shown alone", () => {
		const theirs = createMessage("ai", "tea 🍵", { characterId: "a" });
		plainEarlierReplies([theirs], "b");
		expect(theirs.text).toBe("tea 🍵");
	});
});

describe("spokenByAnother", () => {
	const by = (id?: string) => createMessage("ai", "x", { characterId: id });

	it("spots a reply from a different character", () => {
		expect(spokenByAnother([by("a")], "b")).toBe(true);
		expect(spokenByAnother([by("b")], "b")).toBe(false);
	});

	it("ignores replies with no record of who wrote them", () => {
		expect(spokenByAnother([by()], "b")).toBe(false);
	});
});

describe("wasCutShort", () => {
	it("flags only actionable stop reasons", () => {
		expect(wasCutShort("length")).toBe(true);
		expect(wasCutShort("repetition")).toBe(true);
		expect(wasCutShort("eos")).toBe(false);
		expect(wasCutShort("cancelled")).toBe(true);
		expect(wasCutShort(undefined)).toBe(false);
	});
});

describe("chat title: current behaviour", () => {
	it("a chat that was never renamed is named by its first message", () => {
		const msgs = [u("Plan a trip to Hunza"), a("Sure.")];
		const stored = toConversation(msgs, { id: "c", modelId: "m", modelName: "M" });
		expect(stored.title).toBe("Plan a trip to Hunza");
		expect(pinnedTitle(stored)).toBeNull();
	});

	it("an automatic title follows an edited first message", () => {
		const stored = toConversation([u("old question"), a("x")], { id: "c", modelId: "m", modelName: "M" });
		const title = pinnedTitle(stored);
		const next = toConversation([u("new question"), a("y")], { id: "c", modelId: "m", modelName: "M", title });
		expect(next.title).toBe("new question");
	});
});

describe("chat title: fixed bugs", () => {
	// Before: ChatPage saved every chat with generateTitle(messages), so a rename
	// from the sidebar or history list was undone by the next message.
	it("a renamed chat keeps its title when the chat page saves it again", () => {
		const renamed = {
			...toConversation([u("hello there, can you help me plan a trip"), a("Sure.")], {
				id: "c1",
				modelId: "m",
				modelName: "M",
			}),
			title: "Trip planning (renamed)",
		};
		const shown = fromStored(renamed.messages);
		const saved = toConversation([...shown, u("more"), a("ok")], {
			id: renamed.id,
			modelId: "m",
			modelName: "M",
			title: pinnedTitle(renamed),
		});
		expect(saved.title).toBe("Trip planning (renamed)");
	});
});

describe("undo a delete: current behaviour", () => {
	it("puts the message back where it was", () => {
		const before = [u("q1"), a("a1"), u("q2"), a("a2")];
		const after = before.filter((m) => m.id !== before[1].id);
		expect(reinsertMessage(after, before, before[1].id)).toEqual(before);
	});

	it("puts a deleted first message back on top", () => {
		const before = [u("q1"), a("a1")];
		expect(reinsertMessage([before[1]], before, before[0].id)).toEqual(before);
	});

	it("changes nothing when the message is already there", () => {
		const before = [u("q1"), a("a1")];
		expect(reinsertMessage(before, before, before[0].id)).toBe(before);
	});
});

describe("undo a delete: fixed bugs", () => {
	// Before: Undo restored the whole list as it was at the delete, wiping a
	// message sent (and its reply) in the seconds since.
	it("keeps what was sent after the delete", () => {
		const before = [u("q1"), a("a1"), u("q2"), a("a2")];
		const deleted = before[3];
		const now = [...before.slice(0, 3), u("q3"), a("a3")];
		const restored = reinsertMessage(now, before, deleted.id);
		expect(restored.map((m) => m.text)).toEqual(["q1", "a1", "q2", "a2", "q3", "a3"]);
	});
});
