import { chatService } from "@/services";
import { type InferenceRequest, InferenceAborted } from "@/services/chatService";
import type { InferenceEvent } from "@/services/types";
import { cleanResponse } from "@/utils/cleanResponse";
import { useEffect, useMemo, useReducer } from "react";

/**
 * A one-off test reply on the loaded model ("Try it" on the character and
 * friend editors). See STATE_MACHINES.md (M4).
 *
 * Every run gets a number. Events and errors from any run but the current
 * one are dropped, so stopping a reply and trying again can never mix the
 * old reply into the new one, or end the new one early.
 */
export type TestRunState =
	| { kind: "idle" }
	| { kind: "running"; runId: number; text: string }
	/** Stop was pressed; the model is finishing its current chunk. */
	| { kind: "stopping"; runId: number; text: string }
	| { kind: "done"; text: string }
	| { kind: "failed"; error: string };

export type TestRunAction =
	| { type: "START"; runId: number }
	| { type: "TOKEN"; runId: number; token: string }
	| { type: "COMPLETE"; runId: number }
	| { type: "FAILED"; runId: number; error: string }
	| { type: "STOP" }
	| { type: "RESET" };

export const idleTestRun: TestRunState = { kind: "idle" };

function isRun(state: TestRunState, runId: number): state is Extract<TestRunState, { runId: number }> {
	return (state.kind === "running" || state.kind === "stopping") && state.runId === runId;
}

export function testRunReducer(state: TestRunState, action: TestRunAction): TestRunState {
	switch (action.type) {
		case "START":
			return { kind: "running", runId: action.runId, text: "" };
		case "TOKEN":
			if (!isRun(state, action.runId)) return state;
			return { ...state, text: state.text + action.token };
		case "COMPLETE":
			if (!isRun(state, action.runId)) return state;
			return { kind: "done", text: cleanResponse(state.text) || state.text };
		case "FAILED":
			if (!isRun(state, action.runId)) return state;
			return { kind: "failed", error: action.error };
		case "STOP":
			return state.kind === "running" ? { ...state, kind: "stopping" } : state;
		case "RESET":
			return idleTestRun;
	}
}

/** What the reply area shows. */
export function testRunText(state: TestRunState): string {
	return state.kind === "idle" || state.kind === "failed" ? "" : state.text;
}

function errorText(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

/** The two calls a test run needs, so the runner can be tested without the app. */
export interface TestRunService {
	runInference: (
		request: InferenceRequest,
		onEvent: (event: InferenceEvent) => void,
		signal?: AbortSignal,
	) => Promise<void>;
	stopInference: () => Promise<void>;
}

/**
 * The side effects of test runs, outside React. Every run gets an id and an
 * abort signal:
 * - Stop ends the wait for a busy model (the signal), stops a reply already
 *   running (`stopInference`), and if the reply only started after that
 *   (the stop found nothing to stop), stops it again on its first event.
 * - Leaving the page does the same, whether the run was running or stopping.
 */
export function createTestRunner(dispatch: (action: TestRunAction) => void, service: TestRunService) {
	let lastId = 0;
	let current: { runId: number; abort: AbortController; stopAsked: boolean; stopResent: boolean } | null = null;
	const sendStop = () => {
		service.stopInference().catch(() => {});
	};
	/** Ask the current run to stop; false if there is none or it already was. */
	const halt = (): boolean => {
		const run = current;
		if (!run || run.stopAsked) return false;
		run.stopAsked = true;
		run.abort.abort();
		sendStop();
		return true;
	};

	const start = async (request: InferenceRequest) => {
		const run = { runId: ++lastId, abort: new AbortController(), stopAsked: false, stopResent: false };
		current = run;
		const { runId } = run;
		dispatch({ type: "START", runId });
		const ended = () => {
			if (current === run) current = null;
		};
		const onEvent = (event: InferenceEvent) => {
			if (current === run && run.stopAsked && !run.stopResent) {
				run.stopResent = true;
				sendStop();
			}
			switch (event.event) {
				case "TokenGenerated":
					dispatch({ type: "TOKEN", runId, token: event.data.token });
					break;
				case "GenerationComplete":
					ended();
					dispatch({ type: "COMPLETE", runId });
					break;
				case "Error":
					ended();
					dispatch({ type: "FAILED", runId, error: event.data.message });
					break;
				// No history is sent, so ContextTrimmed cannot fire; reasoning is not shown.
			}
		};
		try {
			await service.runInference(request, onEvent, run.abort.signal);
		} catch (err) {
			ended();
			// Stopped while waiting for the model: nothing ran, so the run just ends.
			if (err instanceof InferenceAborted) dispatch({ type: "COMPLETE", runId });
			else dispatch({ type: "FAILED", runId, error: errorText(err) });
		}
	};

	return {
		start,
		stop: () => {
			if (halt()) dispatch({ type: "STOP" });
		},
		/** Clear the reply, stopping it first if it is still being written. */
		reset: () => {
			halt();
			dispatch({ type: "RESET" });
		},
		/** The page is closing. */
		dispose: () => {
			halt();
		},
	};
}

export function useTestRun() {
	const [state, dispatch] = useReducer(testRunReducer, idleTestRun);
	const runner = useMemo(() => createTestRunner(dispatch, chatService), []);

	// Stop an in-flight test if the user leaves mid-stream.
	useEffect(() => () => runner.dispose(), [runner]);

	return {
		state,
		/** A reply is being written and can be stopped. */
		running: state.kind === "running",
		text: testRunText(state),
		error: state.kind === "failed" ? state.error : null,
		start: runner.start,
		stop: runner.stop,
		reset: runner.reset,
	};
}
