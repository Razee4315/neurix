import { Icon } from "@/components/ui/Icon";
import { useDownloads } from "@/context/DownloadContext";
import { tokens } from "@/theme/tokens";
import { overallProgress } from "@/utils/downloadProgress";
import { isMobile, vibrate } from "@/utils/platform";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import styled from "styled-components";
import { CHAT, CONNECTORS, MODELS, SETTINGS, isIn } from "./navSections";

/** The phone's tab bar. Wide windows use the sidebar instead. */
const TABS = [CHAT, MODELS, CONNECTORS, SETTINGS];

const Bar = styled.nav`
  grid-area: nav;
  display: grid;
  grid-template-columns: repeat(${TABS.length}, minmax(0, 1fr));
  background: ${tokens.colors.background};
  border-top: 1px solid ${tokens.colors.outlineVariant};
  padding: 0 calc(0.5rem + env(safe-area-inset-right, 0px)) env(safe-area-inset-bottom, 0px)
    calc(0.5rem + env(safe-area-inset-left, 0px));

  @media (min-width: ${tokens.breakpoints.wide}) { display: none; }
`;

const Tab = styled.button<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 60px;
  border: none;
  background: transparent;
  color: ${({ $active }) => ($active ? tokens.colors.onSurface : tokens.colors.onSurfaceVariant)};
  font-size: ${tokens.typography.fontSize.xs};
  font-weight: ${({ $active }) => ($active ? tokens.typography.fontWeight.semibold : tokens.typography.fontWeight.medium)};
  font-variant-numeric: tabular-nums;
  line-height: 1;
  cursor: pointer;
  transition: color ${tokens.transitions.fast};

  svg {
    color: ${({ $active }) => ($active ? tokens.colors.primary : "inherit")};
    transition: color ${tokens.transitions.fast};
  }
  &:active { opacity: 0.6; }
`;

export function BottomNav() {
	const { pathname } = useLocation();
	const navigate = useNavigate();
	const { downloads } = useDownloads();
	const downloading = overallProgress(downloads);
	const [keyboardOpen, setKeyboardOpen] = useState(false);
	const initialHeightRef = useRef(Math.max(window.screen.height, window.innerHeight));

	// Hide the bar while the on-screen keyboard is up so it doesn't sit
	// between the input and the keys. Desktop has no on-screen keyboard, and
	// there a smaller window would otherwise read as one.
	useEffect(() => {
		const vv = window.visualViewport;
		if (!vv || !isMobile()) return;
		const onResize = () => setKeyboardOpen(vv.height < initialHeightRef.current * 0.75);
		vv.addEventListener("resize", onResize);
		return () => vv.removeEventListener("resize", onResize);
	}, []);

	if (keyboardOpen) return null;

	return (
		<Bar aria-label="Main">
			{TABS.map((tab) => {
				const active = isIn(tab, pathname);
				const busy = tab === MODELS && downloading !== null;
				return (
					<Tab
						key={tab.path}
						type="button"
						$active={active}
						aria-current={active ? "page" : undefined}
						aria-label={busy ? `${tab.label}, downloading, ${downloading} percent` : tab.label}
						onClick={() => {
							vibrate(5);
							navigate(tab.path);
						}}
					>
						<Icon name={tab.icon} size={22} />
						{busy ? `${downloading}%` : tab.label}
					</Tab>
				);
			})}
		</Bar>
	);
}
