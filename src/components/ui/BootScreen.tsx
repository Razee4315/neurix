import { NeurixLogo } from "@/components/ui/NeurixLogo";

/**
 * The logo while the app starts. The same markup and classes as the first
 * paint in index.html (styles in index.css), so React takes over unnoticed.
 */
export function BootScreen() {
	return (
		<div className="boot" role="status" aria-label="Starting Neurix">
			<NeurixLogo />
			<span className="boot-bar" />
		</div>
	);
}
