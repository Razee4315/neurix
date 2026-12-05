import { Icon } from "@/components/ui/Icon";
import { NeurixLogo } from "@/components/ui/NeurixLogo";
import { alpha } from "@/theme/alpha";
import { tokens } from "@/theme/tokens";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import styled, { keyframes } from "styled-components";
import { BottomNav } from "./BottomNav";
import { Sidebar, SidebarGlyph, SidebarToggle, toggleSidebar, useSidebarCollapsed } from "./Sidebar";
import { EngineStatusChip } from "./TitleBar";

interface AppLayoutProps {
	children: ReactNode;
	title?: string;
	/**
	 * Optional small line shown under the title. Useful for compact metadata
	 * (active character, model name, etc.) so the action area can stay roomy.
	 */
	subtitle?: ReactNode;
	rightActions?: ReactNode;
	/**
	 * When true, hides the global Neurix logo from the top bar. Use on pages
	 * (like the chat page) where the page identity is conveyed by a richer
	 * primary control and the small logo just adds noise.
	 */
	hideLogo?: boolean;
	/**
	 * Show a back button for pages that sit below a tab (history, about,
	 * editor). A string is the route to go to, `true` goes back in history,
	 * and a function lets the page decide (e.g. to confirm unsaved changes).
	 * Needed on desktop, where there is no system back button.
	 */
	back?: string | true | (() => void);
}

/**
 * Phones get the tab bar under the content. Wide windows (desktop) get a
 * full sidebar down the left edge instead, see `Sidebar`.
 */
const Shell = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-areas: "top" "content" "nav";
  height: 100vh;
  height: 100dvh;
  background: ${tokens.surfaces.page};
  overflow: hidden;
  padding-top: env(safe-area-inset-top, 0px);

  @media (min-width: ${tokens.breakpoints.wide}) {
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: "nav top" "nav content";
  }
`;

const TopBar = styled.header<{ $hasSubtitle: boolean }>`
  grid-area: top;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: ${({ $hasSubtitle }) => ($hasSubtitle ? "0.375rem 0.875rem" : "0 0.75rem")};
  min-height: 52px;
  flex-shrink: 0;
  background: ${tokens.colors.background};
  border-bottom: 1px solid ${alpha(tokens.colors.outlineVariant, "80")};
  gap: 0.5rem;
  /* On desktop this row is the window's title bar: room for the window
     buttons at the right, and for macOS's traffic lights at the left when
     there is no sidebar (see TitleBar.tsx). */
  padding-right: calc(0.75rem + var(--window-controls-w, 0px));
  padding-left: calc(0.75rem + var(--window-inset-left, 0px));

  /* Desktop: a 40px integrated title bar over the reading plane. Empty
     stretches drag the window (data-tauri-drag-region). */
  @media (min-width: ${tokens.breakpoints.wide}) {
    min-height: 40px;
    padding: ${({ $hasSubtitle }) => ($hasSubtitle ? "0.125rem 1rem" : "0 1rem")};
    padding-right: calc(0.75rem + var(--window-controls-w, 0px));
    border-bottom-color: transparent;
  }
`;

/* Shown on desktop only while the sidebar is hidden. */
const ShowSidebar = styled(SidebarToggle)`
  display: none;
  margin-left: -0.375rem;
  @media (min-width: ${tokens.breakpoints.wide}) { display: inline-flex; }
`;

/* The sidebar carries the brand on desktop. */
const TopLogo = styled.span`
  display: inline-flex;
  @media (min-width: ${tokens.breakpoints.wide}) { display: none; }
`;

const TitleGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  flex: 1;
`;

const BackBtn = styled.button`
  width: 40px;
  height: 40px;
  margin-left: -0.25rem;
  border-radius: ${tokens.borderRadius.xl};
  border: none;
  background: transparent;
  color: ${tokens.colors.onSurface};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background ${tokens.transitions.fast};

  &:hover { background: ${tokens.colors.surfaceContainerHigh}; }
  &:active { transform: scale(0.92); }
`;

const TitleStack = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
`;

const PageTitle = styled.h1`
  font-family: ${tokens.typography.fontFamily.headline};
  font-size: ${tokens.typography.fontSize.md};
  font-weight: ${tokens.typography.fontWeight.semibold};
  color: ${tokens.colors.onSurface};
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Subtitle = styled.div`
  font-size: ${tokens.typography.fontSize.xs};
  color: ${tokens.colors.onSurfaceVariant};
  line-height: 1.2;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-shrink: 0;
`;

/**
 * Slot used when a page passes a subtitle but no title — e.g. the chat page,
 * where the active character + model pill is the primary identifier.
 */
const PrimarySlot = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
`;

/* Opacity only: a transform here would become the containing block of
   every position: fixed popup opened from a page (the character picker in
   Settings), trapping it inside the content area. */
const contentIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;

const Content = styled.main`
  grid-area: content;
  overflow-y: auto;
  overflow-x: hidden;
  min-height: 0;
  animation: ${contentIn} 0.25s ease-out both;

  /* Touch screens scroll without a bar; a mouse needs to see where it is. */
  @media (pointer: coarse) {
    scrollbar-width: none;
    &::-webkit-scrollbar { width: 0; }
  }
`;

export function AppLayout({ children, title, subtitle, rightActions, hideLogo, back }: AppLayoutProps) {
	const navigate = useNavigate();
	const hasSubtitle = subtitle != null && subtitle !== false;
	const sidebarHidden = useSidebarCollapsed();
	return (
		<Shell>
			{/* data-tauri-drag-region: dragging the empty parts of this row moves
			    the desktop window, and a double-click maximizes it. */}
			<TopBar $hasSubtitle={hasSubtitle && !!title} data-tauri-drag-region>
				<TitleGroup data-tauri-drag-region>
					{sidebarHidden && (
						<ShowSidebar
							type="button"
							aria-label="Show sidebar"
							title="Show sidebar (Ctrl+B)"
							onClick={toggleSidebar}
						>
							<SidebarGlyph />
						</ShowSidebar>
					)}
					{back ? (
						<BackBtn
							type="button"
							aria-label="Back"
							onClick={() => {
								if (typeof back === "function") back();
								else if (back === true) navigate(-1);
								else navigate(back);
							}}
						>
							<Icon name="arrow_back" size={20} />
						</BackBtn>
					) : (
						!hideLogo && (
							<TopLogo>
								<NeurixLogo size={24} />
							</TopLogo>
						)
					)}
					{title ? (
						<TitleStack data-tauri-drag-region>
							<PageTitle data-tauri-drag-region>{title}</PageTitle>
							{hasSubtitle && <Subtitle data-tauri-drag-region>{subtitle}</Subtitle>}
						</TitleStack>
					) : (
						hasSubtitle && <PrimarySlot data-tauri-drag-region>{subtitle}</PrimarySlot>
					)}
				</TitleGroup>
				<Actions>
					<EngineStatusChip />
					{rightActions}
				</Actions>
			</TopBar>
			<Content>{children}</Content>
			<Sidebar />
			<BottomNav />
		</Shell>
	);
}
