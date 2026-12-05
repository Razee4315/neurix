import { Icon } from "@/components/ui/Icon";
import { alpha } from "@/theme/alpha";
import { tokens } from "@/theme/tokens";
import { isMobile, vibrate } from "@/utils/platform";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import styled from "styled-components";

/**
 * `owns` lists route prefixes that belong to a tab without sharing its path,
 * so sub-pages (the character editor, About, a running download) still show
 * where the user is.
 */
const NAV_TABS = [
	{
		icon: "chat_bubble",
		label: "Chat",
		path: "/chat",
		owns: ["/character", "/friend"],
	},
	{ icon: "deployed_code", label: "Models", path: "/models", owns: [] },
	{
		icon: "storefront",
		label: "Store",
		path: "/store",
		owns: ["/downloading"],
	},
	{ icon: "plug", label: "Connect", path: "/connectors", owns: [] },
	{ icon: "settings", label: "Settings", path: "/settings", owns: ["/about"] },
] as const;

const NavOuter = styled.div`
  grid-area: nav;
  width: 100%;
  flex-shrink: 0;
  background: ${tokens.colors.surfaceContainerLow};
  border-top: 1px solid ${tokens.colors.outlineVariant};
  padding-bottom: env(safe-area-inset-bottom, 0px);
  padding-left: env(safe-area-inset-left, 0px);
  padding-right: env(safe-area-inset-right, 0px);
  display: flex;
  justify-content: center;

  /* Wide windows use the sidebar instead. */
  @media (min-width: ${tokens.breakpoints.wide}) {
    display: none;
  }
`;

const NavBar = styled.nav`
  display: flex;
  align-items: center;
  justify-content: space-around;
  width: 100%;
  max-width: 420px;
  height: 60px;
  padding: 0 0.25rem;

  @media (min-width: ${tokens.breakpoints.wide}) {
    flex-direction: column;
    justify-content: flex-start;
    gap: 0.5rem;
    height: auto;
    padding: 0.75rem 0;
  }
`;

const Tab = styled.button<{ $active: boolean }>`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  flex: 1;
  height: 100%;
  /* Comfortable thumb targets on every phone. */
  min-width: 44px;
  min-height: 44px;
  border: none;
  background: transparent;
  cursor: pointer;
  color: ${({ $active }) => ($active ? tokens.colors.primary : tokens.colors.onSurfaceVariant)};
  transition: color ${tokens.transitions.normal}, transform ${tokens.transitions.fast};

  &:hover { color: ${({ $active }) => ($active ? tokens.colors.primary : tokens.colors.onSurface)}; }
  &:active { transform: scale(0.92); }

  @media (min-width: ${tokens.breakpoints.wide}) {
    flex: none;
    width: 100%;
    height: 60px;
    gap: 5px;
  }
`;

const Pill = styled.span<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 28px;
  border-radius: ${tokens.borderRadius.circle};
  background: ${({ $active }) => ($active ? alpha(tokens.colors.primary, "1f") : "transparent")};
  box-shadow: inset 0 0 0 1px ${({ $active }) => ($active ? alpha(tokens.colors.primary, "4d") : "transparent")};
  transition: background ${tokens.transitions.fast}, box-shadow ${tokens.transitions.fast};
`;

const TabLabel = styled.span<{ $active: boolean }>`
  font-family: ${tokens.typography.fontFamily.label};
  font-size: 0.6875rem;
  font-weight: ${({ $active }) =>
		$active ? tokens.typography.fontWeight.bold : tokens.typography.fontWeight.medium};
  line-height: 1;
`;

export function BottomNav() {
	const location = useLocation();
	const navigate = useNavigate();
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
		<NavOuter>
			<NavBar aria-label="Main">
				{NAV_TABS.map((tab) => {
					const isActive =
						location.pathname.startsWith(tab.path) ||
						tab.owns.some((prefix) => location.pathname.startsWith(prefix));
					return (
						<Tab
							key={tab.path}
							type="button"
							$active={isActive}
							onClick={() => {
								vibrate(5);
								navigate(tab.path);
							}}
							aria-current={isActive ? "page" : undefined}
						>
							<Pill $active={isActive}>
								<Icon name={tab.icon} size={21} fill={isActive} />
							</Pill>
							<TabLabel $active={isActive}>{tab.label}</TabLabel>
						</Tab>
					);
				})}
			</NavBar>
		</NavOuter>
	);
}
