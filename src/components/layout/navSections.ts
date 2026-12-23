/**
 * The app's main places, shared by the desktop sidebar and the phone's tab
 * bar. `owns` lists route prefixes that belong to a place without sharing its
 * path, so a page below it (the store, a running download) still shows where
 * the user is.
 */
export interface NavSection {
	icon: string;
	label: string;
	path: string;
	owns: readonly string[];
}

export const CHAT: NavSection = { icon: "chat_bubble", label: "Chat", path: "/chat", owns: ["/character", "/friend"] };
export const MODELS: NavSection = { icon: "deployed_code", label: "Models", path: "/models", owns: ["/store", "/downloading"] };
export const CONNECTORS: NavSection = { icon: "plug", label: "Connectors", path: "/connectors", owns: [] };
export const SETTINGS: NavSection = { icon: "settings", label: "Settings", path: "/settings", owns: [] };

export function isIn(section: NavSection, pathname: string): boolean {
	return pathname.startsWith(section.path) || section.owns.some((prefix) => pathname.startsWith(prefix));
}
