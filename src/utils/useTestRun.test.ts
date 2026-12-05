import { InferenceAborted } from "@/services/chatService";
import type { InferenceEvent } from "@/services/types";
import { describe, expect, it, vi } from "vitest";
import {
	type TestRunAction,
	type TestRunState,
	createTestRunner,
	idleTestRun,
	testRunReducer,
	testRunText,
} from "./useTestRun";

const run = (...actions: TestRunAction[]): TestRunState => actions.reduce(testRunReducer, idleTestRun);

describe("test run: current behaviour", () => {
	it("streams tokens into the reply and cleans it when complete", () => {
		const s = run(
			{ type: "START", runId: 1 },
			{ type: "TOKEN", runId: 1, token: "Hello" },
			{ type: "TOKEN", runId: 1, token: " there" },
		);
		expect(s).toEqual({ kind: "running", runId: 1, text: "Hello there" });
		const done = testRunReducer(s, { type: "COMPLETE", runId: 1 });
		expect(done.kind).toBe("done");
		expect(testRunText(done)).toBe("Hello there");
	});

	it("an error replaces the reply with the message", () => {
		const s = run({ type: "START", runId: 1 }, { type: "TOKEN", runId: 1, token: "Hi" }, {
			type: "FAILED",
			runId: 1,
			error: "No model loaded",
		});
		expect(s).toEqual({ kind: "failed", error: "No model loaded" });
		expect(testRunText(s)).toBe("");
	});

	it("stop keeps what was written and frees the Try button", () => {
		const s = run({ type: "START", runId: 1 }, { type: "TOKEN", runId: 1, token: "Hi" }, { type: "STOP" });
		expect(s).toEqual({ kind: "stopping", runId: 1, text: "Hi" });
		expect(testRunReducer(s, { type: "COMPLETE", runId: 1 })).toEqual({ kind: "done", text: "Hi" });
	});

	it("a new try starts from an empty reply", () => {
		const s = run({ type: "START", runId: 1 }, { type: "TOKEN", runId: 1, token: "old" }, { type: "COMPLETE", runId: 1 });
		expect(testRunReducer(s, { type: "START", runId: 2 })).toEqual({ kind: "running", runId: 2, text: "" });
	});

	it("reset clears everything", () => {
		expect(run({ type: "START", runId: 1 }, { type: "RESET" })).toEqual(idleTestRun);
	});
});

describe("test run: fixed bugs", () => {
	it("stop then try again: late tokens from the old run stay out of the new reply", () => {
		const s = run(
			{ type: "START", runId: 1 },
			{ type: "STOP" },
			{ type: "START", runId: 2 },
			{ type: "TOKEN", runId: 1, token: "stale" },
			{ type: "TOKEN", runId: 2, token: "fresh" },
		);
		expect(testRunText(s)).toBe("fresh");
	});

	it("stop then try again: the old run finishing does not end the new one", () => {
		const s = run({ type: "START", runId: 1 }, { type: "STOP" }, { type: "START", runId: 2 }, { type: "COMPLETE", runId: 1 });
		expect(s.kind).toBe("running");
	});

	it("an old run's error does not fail the new one", () => {
		const s = run({ type: "START", runId: 1 }, { type: "START", runId: 2 }, { type: "FAILED", runId: 1, error: "busy" });
		expect(s.kind).toBe("running");
	});

	it("after a reset, the run still finishing cannot bring its reply back", () => {
		const s = run({ type: "START", runId: 1 }, { type: "RESET" }, { type: "TOKEN", runId: 1, token: "x" });
		expect(s).toEqual(idleTestRun);
	});
});

/* ── The runner (side effects) ── */


/** A fake model: each call waits until the test lets it start or aborts it. */
function fakeService() {
	const calls: { emit: (e: InferenceEvent) => void; signal?: AbortSignal; finish: () => void }[] = [];
	const service = {
		stopInference: vi.fn(async () => {}),
		runInference: vi.fn(
			(_request: unknown, onEvent: (e: InferenceEvent) => void, signal?: AbortSignal) =>
				new Promise<void>((resolve, reject) => {
					signal?.addEventListener("abort", () => reject(new InferenceAborted()));
					calls.push({ emit: onEvent, signal, finish: resolve });
				}),
		),
	};
	return { service, calls };
}

function harness() {
	let state: TestRunState = idleTestRun;
	const { service, calls } = fakeService();
	const runner = createTestRunner((a) => {
		state = testRunReducer(state, a);
	}, service);
	return { runner, service, calls, state: () => state };
}

const request = { prompt: "hi", systemPrompt: "s", history: [], temperature: 0.7, topP: 0.9, maxTokens: 64 };
const token = (t: string): InferenceEvent => ({ event: "TokenGenerated", data: { token: t, tokens_per_second: 1 } } as InferenceEvent);
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("test runner: current behaviour", () => {
	it("streams a reply and completes it", async () => {
		const h = harness();
		void h.runner.start(request);
		h.calls[0].emit(token("Hello"));
		h.calls[0].emit({ event: "GenerationComplete", data: {} } as InferenceEvent);
		expect(h.state()).toMatchObject({ kind: "done", text: "Hello" });
		expect(h.service.stopInference).not.toHaveBeenCalled();
	});

	it("Stop on a running reply sends one stop and ends in stopping", () => {
		const h = harness();
		void h.runner.start(request);
		h.calls[0].emit(token("Hi"));
		h.runner.stop();
		h.runner.stop();
		expect(h.state().kind).toBe("stopping");
		expect(h.service.stopInference).toHaveBeenCalledTimes(1);
	});
});

describe("test runner: fixed bugs", () => {
	// Before: Stop while the model was busy did not end the wait, so the reply
	// started later anyway and could not be stopped.
	it("Stop during the wait for a busy model ends the wait", async () => {
		const h = harness();
		const done = h.runner.start(request);
		h.runner.stop();
		expect(h.calls[0].signal?.aborted).toBe(true);
		await done;
		expect(h.state().kind).toBe("done");
	});

	it("a reply that starts after Stop found nothing to stop is stopped on its first event", () => {
		const h = harness();
		void h.runner.start(request);
		h.runner.stop();
		expect(h.service.stopInference).toHaveBeenCalledTimes(1);
		// The backend had not registered the reply yet; it starts now.
		h.calls[0].emit(token("late"));
		h.calls[0].emit(token("more"));
		expect(h.service.stopInference).toHaveBeenCalledTimes(2);
	});

	// Before: leaving the page only stopped a run in "running", never one in "stopping".
	it("leaving the page stops a run that is still stopping when it shows life", () => {
		const h = harness();
		void h.runner.start(request);
		h.runner.stop();
		h.runner.dispose();
		h.calls[0].emit(token("zombie"));
		expect(h.service.stopInference).toHaveBeenCalledTimes(2);
	});

	it("leaving the page mid-reply stops it and ends the wait", () => {
		const h = harness();
		void h.runner.start(request);
		h.runner.dispose();
		expect(h.service.stopInference).toHaveBeenCalledTimes(1);
		expect(h.calls[0].signal?.aborted).toBe(true);
	});

	it("an old run's late first event never stops the newer run", async () => {
		const h = harness();
		const first = h.runner.start(request);
		h.runner.stop();
		await first;
		void h.runner.start(request);
		h.calls[0].emit(token("old"));
		expect(h.service.stopInference).toHaveBeenCalledTimes(1);
		h.calls[1].emit(token("new"));
		expect(h.state()).toMatchObject({ kind: "running", text: "new" });
		await flush();
	});
});
