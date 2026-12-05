import { describe, expect, it } from "vitest";
import { closesFence, closingLine, nextFence, openingFence } from "./fences";

describe("openingFence", () => {
	it("reads backtick and tilde fences with their info string", () => {
		expect(openingFence("```js")).toEqual({ char: "`", length: 3, info: "js" });
		expect(openingFence("````markdown")).toEqual({ char: "`", length: 4, info: "markdown" });
		expect(openingFence("~~~ python")).toEqual({ char: "~", length: 3, info: "python" });
		expect(openingFence("```html site/index.html")?.info).toBe("html site/index.html");
	});

	it("allows the indentation models use inside lists", () => {
		expect(openingFence("   ```bash")?.info).toBe("bash");
	});

	it("is not fooled by short runs or inline code", () => {
		expect(openingFence("``x``")).toBeNull();
		expect(openingFence("```x``` is inline")).toBeNull();
		expect(openingFence("text ```js")).toBeNull();
	});
});

describe("closesFence", () => {
	const three = { char: "`", length: 3, info: "" } as const;
	const four = { char: "`", length: 4, info: "markdown" } as const;

	it("closes on the same character, at least as long, with nothing after it", () => {
		expect(closesFence("```", three)).toBe(true);
		expect(closesFence("  ````  ", three)).toBe(true);
		expect(closesFence("````", four)).toBe(true);
	});

	it("bugs it prevents: an inner fence ending an outer one", () => {
		expect(closesFence("```", four)).toBe(false);
		expect(closesFence("```python", three)).toBe(false);
		expect(closesFence("~~~", three)).toBe(false);
	});

	it("writes a matching closing line", () => {
		expect(closingLine(four)).toBe("````");
	});
});

describe("nextFence", () => {
	it("tracks a ```` block across inner ``` blocks", () => {
		const lines = ["````md", "```bash", "npm i", "```", "````", "after"];
		const open: boolean[] = [];
		let fence = null;
		for (const line of lines) {
			fence = nextFence(fence, line);
			open.push(fence !== null);
		}
		expect(open).toEqual([true, true, true, true, false, false]);
	});
});
