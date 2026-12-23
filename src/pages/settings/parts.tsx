import { Icon } from "@/components/ui/Icon";
import { tokens } from "@/theme/tokens";
import { type ReactNode, useId } from "react";
import styled, { css } from "styled-components";

/* The pieces every settings section is made of: plain rows, split by a
   hairline. No cards and no icons, so the words are what you see. */

export const Rows = styled.div`
  && > * + * { border-top: 1px solid ${tokens.colors.outlineVariant}; }
`;

const line = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  width: 100%;
  min-height: 4.25rem;
  padding: 0.875rem 0;
`;

const Line = styled.div`${line}`;

const Pressable = styled.button<{ $danger?: boolean }>`
  ${line}
  border: none;
  background: none;
  color: ${({ $danger }) => ($danger ? tokens.colors.error : tokens.colors.onSurface)};
  font: inherit;
  text-align: left;
  cursor: pointer;

  > svg { flex-shrink: 0; color: ${tokens.colors.onSurfaceVariant}; transition: transform ${tokens.transitions.fast}; }
  &:hover > svg { transform: translateX(3px); }
  &:hover strong { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; }
  &:disabled { opacity: 0.5; cursor: default; }
  &:disabled strong { text-decoration: none; }
`;

const Text = styled.span`
  min-width: 0;

  strong {
    display: block;
    font-size: ${tokens.typography.fontSize.md};
    font-weight: ${tokens.typography.fontWeight.medium};
    color: inherit;
  }
  small {
    display: block;
    margin-top: 0.125rem;
    font-size: ${tokens.typography.fontSize.base};
    line-height: 1.45;
    color: ${tokens.colors.onSurfaceVariant};
    overflow-wrap: anywhere;
  }
`;

const Value = styled.span`
  flex-shrink: 0;
  color: ${tokens.colors.onSurfaceVariant};
  font-size: ${tokens.typography.fontSize.base};

  kbd {
    display: inline-block;
    min-width: 1.75rem;
    margin-left: 0.25rem;
    padding: 0.25rem 0.5rem;
    border-radius: ${tokens.borderRadius.md};
    background: ${tokens.colors.surfaceContainerHigh};
    color: ${tokens.colors.onSurface};
    font-family: inherit;
    text-align: center;
  }
`;

/** A label with something at its right: a control, a value, nothing. */
export function Row({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
	return (
		<Line>
			<Text>
				<strong>{title}</strong>
				{sub && <small>{sub}</small>}
			</Text>
			{children && <Value>{children}</Value>}
		</Line>
	);
}

interface PressRowProps {
	title: string;
	sub?: string;
	onClick: () => void;
	disabled?: boolean;
	danger?: boolean;
	/** It opens something, rather than doing something. */
	opens?: boolean;
}

export function PressRow({ title, sub, onClick, disabled, danger, opens }: PressRowProps) {
	return (
		<Pressable type="button" $danger={danger} disabled={disabled} onClick={onClick}>
			<Text>
				<strong>{title}</strong>
				{sub && <small>{sub}</small>}
			</Text>
			{opens && <Icon name="chevron_right" size={20} />}
		</Pressable>
	);
}

const Track = styled.button<{ $on: boolean }>`
  position: relative;
  flex-shrink: 0;
  width: 46px;
  height: 28px;
  border: none;
  border-radius: 14px;
  background: ${({ $on }) => ($on ? tokens.colors.primary : tokens.colors.surfaceContainerHighest)};
  cursor: pointer;
  transition: background ${tokens.transitions.normal};

  /* A fingertip needs more than the switch itself. */
  &::before { content: ""; position: absolute; inset: -10px -6px; }
  &::after {
    content: "";
    position: absolute;
    top: 4px;
    left: 4px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: ${({ $on }) => ($on ? tokens.colors.onPrimaryContainer : tokens.colors.outline)};
    transform: translateX(${({ $on }) => ($on ? "18px" : "0")});
    transition: transform ${tokens.transitions.normal}, background ${tokens.transitions.normal};
  }
  &:disabled { opacity: 0.5; cursor: default; }
`;

interface SwitchRowProps {
	title: string;
	sub?: string;
	on: boolean;
	onChange: (on: boolean) => void;
	disabled?: boolean;
}

export function SwitchRow({ title, sub, on, onChange, disabled }: SwitchRowProps) {
	const id = useId();
	return (
		<Line>
			<Text>
				<strong id={id}>{title}</strong>
				{sub && <small id={`${id}-sub`}>{sub}</small>}
			</Text>
			<Track
				type="button"
				role="switch"
				$on={on}
				aria-checked={on}
				aria-labelledby={id}
				aria-describedby={sub ? `${id}-sub` : undefined}
				disabled={disabled}
				onClick={() => onChange(!on)}
			/>
		</Line>
	);
}

/** A native select or number field, in the row's own style. */
export const Field = styled.select`
  min-height: 44px;
  max-width: 11rem;
  padding: 0 0.75rem;
  border: 1px solid ${tokens.colors.outlineVariant};
  border-radius: ${tokens.borderRadius.lg};
  background: ${tokens.colors.surfaceContainerLow};
  color: ${tokens.colors.onSurface};
  font: inherit;
  font-size: ${tokens.typography.fontSize.base};

  &:hover { border-color: ${tokens.colors.outline}; }
  &:disabled { opacity: 0.5; }
`;

export const GroupTitle = styled.h2`
  margin: 2.5rem 0 1rem;
  font-size: ${tokens.typography.fontSize.base};
  font-weight: ${tokens.typography.fontWeight.medium};
  color: ${tokens.colors.onSurfaceVariant};

  &:first-child { margin-top: 0; }
`;

/* ── Text size: a small A, a big A, and four stops between them ── */

const Scale = styled.div`
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 1rem;
  padding: 0.25rem 0 1rem;

  > span { font-family: ${tokens.typography.fontFamily.headline}; font-weight: ${tokens.typography.fontWeight.medium}; line-height: 1; }
  > span:first-child { font-size: 0.9375rem; }
  > span:last-child { font-size: 1.625rem; }

  input {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 44px;
    margin: 0;
    background: transparent;
    cursor: pointer;
  }
  /* the line, with a mark at each stop */
  input::-webkit-slider-runnable-track {
    height: 28px;
    background:
      radial-gradient(circle at center, ${tokens.colors.outline} 3px, transparent 3.5px) 0 50% / 28px 28px no-repeat,
      radial-gradient(circle at center, ${tokens.colors.outline} 3px, transparent 3.5px) 33.33% 50% / 28px 28px no-repeat,
      radial-gradient(circle at center, ${tokens.colors.outline} 3px, transparent 3.5px) 66.66% 50% / 28px 28px no-repeat,
      radial-gradient(circle at center, ${tokens.colors.outline} 3px, transparent 3.5px) 100% 50% / 28px 28px no-repeat,
      linear-gradient(${tokens.colors.outlineVariant}, ${tokens.colors.outlineVariant}) 50% 50% / calc(100% - 28px) 2px no-repeat;
  }
  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 28px;
    height: 28px;
    border: 7px solid ${tokens.colors.primary};
    border-radius: 50%;
    background: ${tokens.colors.background};
  }
  input:focus-visible { outline: none; }
  input:focus-visible::-webkit-slider-thumb { outline: 2px solid ${tokens.colors.onSurface}; outline-offset: 2px; }
`;

interface TextSizeProps {
	/** Names of the stops, smallest first. */
	stops: string[];
	at: number;
	onChange: (at: number) => void;
}

export function TextSize({ stops, at, onChange }: TextSizeProps) {
	return (
		<Scale>
			<span aria-hidden="true">A</span>
			<input
				type="range"
				min={0}
				max={stops.length - 1}
				step={1}
				value={at}
				aria-label="Text size"
				aria-valuetext={stops[at]}
				onChange={(e) => onChange(Number(e.target.value))}
			/>
			<span aria-hidden="true">A</span>
		</Scale>
	);
}
