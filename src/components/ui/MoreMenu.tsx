import { Icon } from "@/components/ui/Icon";
import { tokens } from "@/theme/tokens";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styled, { keyframes } from "styled-components";

export interface MoreMenuItem {
	label: string;
	icon: string;
	onSelect: () => void;
	/** Shown ticked, for a choice that is already made. */
	checked?: boolean;
	danger?: boolean;
	/** Starts a new group: a line is drawn above it. */
	separated?: boolean;
}

const appear = keyframes`
  from { opacity: 0; transform: scale(0.97); }
  to { opacity: 1; transform: none; }
`;

const Trigger = styled.button`
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border: none;
  border-radius: ${tokens.borderRadius.lg};
  background: transparent;
  color: ${tokens.colors.onSurfaceVariant};
  cursor: pointer;

  &:hover,
  &[aria-expanded="true"] {
    background: ${tokens.colors.surfaceContainerHighest};
    color: ${tokens.colors.onSurface};
  }
`;

const Panel = styled.div`
  position: fixed;
  z-index: ${tokens.zIndex.overlay};
  min-width: 13rem;
  max-width: calc(100vw - 1.5rem);
  max-height: min(24rem, calc(100vh - 1.5rem));
  overflow-y: auto;
  padding: 0.375rem;
  border: 1px solid ${tokens.colors.outlineVariant};
  border-radius: ${tokens.borderRadius.xl};
  background: ${tokens.colors.surfaceContainer};
  box-shadow: ${tokens.shadows.elevated};
  transform-origin: top right;
  animation: ${appear} ${tokens.transitions.fast} both;
`;

const Row = styled.button<{ $danger?: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 40px;
  padding: 0 0.75rem;
  border: none;
  border-radius: ${tokens.borderRadius.lg};
  background: transparent;
  color: ${({ $danger }) => ($danger ? tokens.colors.error : tokens.colors.onSurface)};
  font-size: ${tokens.typography.fontSize.base};
  text-align: left;
  cursor: pointer;

  @media (pointer: coarse) { min-height: 48px; }

  &:hover,
  &:focus-visible { background: ${tokens.colors.surfaceContainerHighest}; outline: none; }
  > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

const Line = styled.div`
  height: 1px;
  margin: 0.375rem 0.5rem;
  background: ${tokens.colors.outlineVariant};
`;

/**
 * The "⋯" button and its menu. It opens over everything (in a portal, so a
 * scrolling or animated list cannot clip it) and upwards near the bottom edge.
 * Arrow keys move, Escape and a click elsewhere close it.
 */
export function MoreMenu({ label, items }: { label: string; items: MoreMenuItem[] }) {
	const [open, setOpen] = useState(false);
	const trigger = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		if (!open || !trigger.current || !panel.current) return;
		const at = trigger.current.getBoundingClientRect();
		const box = panel.current;
		const { offsetWidth: w, offsetHeight: h } = box;
		const below = at.bottom + 4 + h <= window.innerHeight - 12;
		box.style.top = `${below ? at.bottom + 4 : Math.max(12, at.top - 4 - h)}px`;
		box.style.left = `${Math.max(12, at.right - w)}px`;
		box.querySelector("button")?.focus({ preventScroll: true });
	}, [open]);

	useEffect(() => {
		if (!open) return;
		const close = (e: Event) => {
			const target = e.target as Node;
			if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
		};
		const dismiss = () => setOpen(false);
		document.addEventListener("pointerdown", close, true);
		document.addEventListener("scroll", close, true);
		window.addEventListener("resize", dismiss);
		return () => {
			document.removeEventListener("pointerdown", close, true);
			document.removeEventListener("scroll", close, true);
			window.removeEventListener("resize", dismiss);
		};
	}, [open]);

	const onKeyDown = (e: React.KeyboardEvent) => {
		const rows = [...(panel.current?.querySelectorAll("button") ?? [])];
		const at = rows.indexOf(document.activeElement as HTMLButtonElement);
		const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
		if (e.key === "Escape" || e.key === "Tab") {
			e.stopPropagation();
			if (e.key === "Escape") e.preventDefault();
			setOpen(false);
			trigger.current?.focus();
		} else if (step) {
			e.preventDefault();
			rows[(at + step + rows.length) % rows.length]?.focus();
		}
	};

	return (
		<>
			<Trigger
				ref={trigger}
				type="button"
				aria-label={label}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={() => setOpen((v) => !v)}
			>
				<Icon name="more_horiz" size={20} />
			</Trigger>
			{open &&
				createPortal(
					<Panel ref={panel} role="menu" aria-label={label} onKeyDown={onKeyDown}>
						{items.map((item) => (
							<Fragment key={item.label}>
								{item.separated && <Line />}
								<Row
									type="button"
									role={item.checked === undefined ? "menuitem" : "menuitemradio"}
									aria-checked={item.checked}
									$danger={item.danger}
									onClick={() => {
										setOpen(false);
										item.onSelect();
									}}
								>
									<Icon name={item.icon} size={17} />
									<span>{item.label}</span>
									{item.checked && <Icon name="check" size={16} color={tokens.colors.primary} />}
								</Row>
							</Fragment>
						))}
					</Panel>,
					document.body,
				)}
		</>
	);
}
