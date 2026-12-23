import { useSyncExternalStore } from "react";

/** The same width where the tab bar gives way to the sidebar (tokens.breakpoints.wide). */
const QUERY = "(min-width: 900px)";

function subscribe(listener: () => void): () => void {
	const query = window.matchMedia(QUERY);
	query.addEventListener("change", listener);
	return () => query.removeEventListener("change", listener);
}

/** True in a desktop-sized window, following it as it is resized. */
export function useWide(): boolean {
	return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
}
