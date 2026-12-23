import { openUrl } from "@tauri-apps/plugin-opener";
import { PressRow, Row, Rows } from "./parts";

const REPO = "https://github.com/Razee4315/neurix";

const open = (url: string) => {
	openUrl(url).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
};

export function AboutSection() {
	return (
		<Rows>
			<Row title="Version">{import.meta.env.VITE_APP_VERSION ?? "dev"}</Row>
			<Row title="Made by">Saqlain Abbas</Row>
			<PressRow title="Source code" sub="Open source, on GitHub" onClick={() => open(REPO)} opens />
			<PressRow
				title="Privacy policy"
				sub="What stays here, and what goes online"
				onClick={() => open(`${REPO}/blob/main/PRIVACY_POLICY.md`)}
				opens
			/>
			<PressRow title="Get help" sub="Report a problem or ask" onClick={() => open(`${REPO}/issues`)} opens />
		</Rows>
	);
}
