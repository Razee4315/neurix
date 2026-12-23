/**
 * The small native bridge the Android app exposes as `window.NeurixScreen`
 * (see ScreenBridge.kt). It does not exist on desktop or in a browser, so
 * every call here is optional and silent when the bridge is missing.
 */
interface NeurixScreen {
	keepOn(on: boolean): void;
}

/** Stop the phone from locking itself, for as long as a model is downloading. */
export function keepScreenOn(on: boolean): void {
	try {
		(window as Window & { NeurixScreen?: NeurixScreen }).NeurixScreen?.keepOn(on);
	} catch {
		// The download still runs; the screen may just turn off.
	}
}
