import { describe, expect, it } from "vitest";
import { createSerialQueue } from "./serial";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("serial queue: current behaviour", () => {
	it("returns each job's own result", async () => {
		const enqueue = createSerialQueue();
		await expect(Promise.all([enqueue(async () => 1), enqueue(async () => 2)])).resolves.toEqual([1, 2]);
	});

	it("a failed job rejects its caller and the next job still runs", async () => {
		const enqueue = createSerialQueue();
		const bad = enqueue(async () => {
			throw new Error("no");
		});
		const good = enqueue(async () => "ok");
		await expect(bad).rejects.toThrow("no");
		await expect(good).resolves.toBe("ok");
	});
});

describe("serial queue: fixed bugs", () => {
	// Before (CharacterContext): saveCustom and setActiveCharacter each read the
	// stored character list and wrote the whole list back. Overlapping, the
	// second write dropped the first one's change (a friend's new memory).
	it("two read-modify-write updates both land", async () => {
		const enqueue = createSerialQueue();
		let stored: string[] = [];
		const update = (add: string) =>
			enqueue(async () => {
				const read = [...stored];
				await tick(); // the IPC round trip
				stored = [...read, add];
			});
		await Promise.all([update("memory"), update("last_used_at")]);
		expect(stored).toEqual(["memory", "last_used_at"]);
	});
});
