import { describe, expect, it } from "vitest";
import { hasScripts } from "./HtmlPreview";

describe("hasScripts", () => {
	it("spots script tags and inline handlers", () => {
		expect(hasScripts("<body><script>alert(1)</script></body>")).toBe(true);
		expect(hasScripts('<SCRIPT src="x.js"></SCRIPT>')).toBe(true);
		expect(hasScripts('<button onclick="go()">Go</button>')).toBe(true);
		expect(hasScripts('<img src="a.png" onerror = "x()">')).toBe(true);
	});

	it("leaves plain pages alone", () => {
		expect(hasScripts("<h1>Hello</h1><p>No scripts, only a description.</p>")).toBe(false);
		expect(hasScripts('<div class="scripted">transcripts</div>')).toBe(false);
		expect(hasScripts("<p>Click the button once you are ready</p>")).toBe(false);
	});
});
