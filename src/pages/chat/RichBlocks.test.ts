import { describe, expect, it } from "vitest";
import { createDiagramCache } from "./RichBlocks";

const svg = (id: string) => `<svg id="${id}"><style>#${id} .node{fill:red}</style><marker id="${id}_end"/></svg>`;

describe("createDiagramCache", () => {
	it("gives back a drawn diagram for the same theme and source", () => {
		const cache = createDiagramCache(4);
		cache.set("dark", "graph TD; A-->B", "mmd-r1", svg("mmd-r1"));
		expect(cache.get("dark", "graph TD; A-->B", "mmd-r1")).toBe(svg("mmd-r1"));
	});

	it("draws again in the other theme", () => {
		const cache = createDiagramCache(4);
		cache.set("dark", "graph TD; A-->B", "mmd-r1", svg("mmd-r1"));
		expect(cache.get("default", "graph TD; A-->B", "mmd-r1")).toBeNull();
	});

	it("moves every id in the SVG to the id it is shown with", () => {
		const cache = createDiagramCache(4);
		cache.set("dark", "x", "mmd-r1", svg("mmd-r1"));
		expect(cache.get("dark", "x", "mmd-r7")).toBe(svg("mmd-r7"));
	});

	it("holds at most `max`, dropping the least recently used", () => {
		const cache = createDiagramCache(2);
		cache.set("dark", "a", "i", "A");
		cache.set("dark", "b", "i", "B");
		cache.get("dark", "a", "i");
		cache.set("dark", "c", "i", "C");
		expect(cache.get("dark", "b", "i")).toBeNull();
		expect(cache.get("dark", "a", "i")).toBe("A");
		expect(cache.get("dark", "c", "i")).toBe("C");
	});
});
