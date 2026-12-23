import { Icon } from "@/components/ui/Icon";
import { THEMES, type ThemeDefinition, themeVariables } from "@/theme/themes";
import { tokens } from "@/theme/tokens";
import type { CSSProperties } from "react";
import styled from "styled-components";

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.5rem 1.25rem;

  @media (max-width: 480px) { gap: 1.25rem 0.875rem; }
`;

const Option = styled.button`
  display: block;
  min-width: 0;
  padding: 0;
  border: none;
  background: none;
  color: ${tokens.colors.onSurface};
  text-align: left;
  cursor: pointer;

  &:focus-visible { outline: none; }
`;

/* The selection is drawn outside the preview, in the app's own accent, with
   a gap, so it never changes what the preview looks like. */
const Frame = styled.span<{ $active: boolean }>`
  display: block;
  border-radius: 14px;
  outline: 2px solid ${({ $active }) => ($active ? tokens.colors.primary : "transparent")};
  outline-offset: 3px;
  transition: outline-color ${tokens.transitions.fast};

  ${Option}:hover & { outline-color: ${({ $active }) => ($active ? tokens.colors.primary : tokens.colors.outlineVariant)}; }
  ${Option}:focus-visible & { outline-color: ${tokens.colors.onSurface}; }
`;

/* A small Neurix window. The theme's variables are set on this element (see
   `themeVariables`), so its typeface, colours, corners and texture are the
   real ones. Its own corner stays the same for all, like a window's. */
const Window = styled.span`
  position: relative;
  display: grid;
  grid-template-columns: 24% 1fr;
  aspect-ratio: 16 / 9.6;
  overflow: hidden;
  border-radius: 11px;
  background: ${tokens.surfaces.page};
  color: ${tokens.colors.onSurface};
  box-shadow: inset 0 0 0 1px ${tokens.colors.outlineVariant};
  container-type: inline-size;
  font-family: ${tokens.typography.fontFamily.body};
  font-size: clamp(8px, 4.1cqw, 13px);
  line-height: 1.35;

  /* paper grain, scanlines */
  &::after {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--overlay, none);
    opacity: var(--overlay-opacity, 0);
  }
`;

const Side = styled.span`
  display: flex;
  flex-direction: column;
  gap: 7%;
  padding: 16% 14%;
  background: ${tokens.colors.surfaceContainerLow};
  border-right: 1px solid ${tokens.colors.outlineVariant};

  i {
    height: 4px;
    border-radius: 2px;
    background: ${tokens.colors.onSurfaceVariant};
    opacity: 0.4;
  }
  i:first-child { width: 45%; background: ${tokens.colors.primary}; opacity: 1; margin-bottom: 8%; }
  i:nth-child(3) { width: 80%; }
  i:nth-child(4) { width: 62%; }
`;

const Chat = styled.span`
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 1em 1.1em;
  font-size: clamp(9px, 5.4cqw, 13px);
`;

const Asked = styled.span`
  align-self: flex-end;
  padding: 0.4em 0.75em;
  border-radius: calc(var(--radius-lg) * 0.65);
  background: ${tokens.colors.surfaceContainerHigh};
`;

const Answer = styled.span`
  margin-top: 0.8em;
  font-family: ${tokens.typography.fontFamily.headline};
  font-weight: 600;
  letter-spacing: var(--headline-tracking, 0);
`;

const Lines = styled.span`
  display: grid;
  gap: 0.5em;
  margin-top: 0.7em;

  i {
    height: 4px;
    border-radius: 2px;
    background: ${tokens.colors.onSurfaceVariant};
    opacity: 0.4;
  }
  i:first-child { width: 88%; }
  i:nth-child(2) { width: 94%; }
  i:last-child { width: 56%; }
`;

const Composer = styled.span`
  display: flex;
  justify-content: flex-end;
  margin-top: auto;
  padding: 0.35em;
  border: 1px solid ${tokens.colors.outlineVariant};
  border-radius: calc(var(--radius-xl) * 0.6);
  background: ${tokens.colors.surfaceContainer};

  i {
    width: 1.5em;
    height: 1.5em;
    border-radius: calc(var(--radius-lg) * 0.5);
    background: ${tokens.colors.primary};
  }
`;

const Name = styled.span<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: 0.375rem;
  min-height: 1.5rem;
  margin-top: 0.75rem;
  font-size: ${tokens.typography.fontSize.md};
  font-weight: ${tokens.typography.fontWeight.medium};
  color: ${({ $active }) => ($active ? tokens.colors.onSurface : tokens.colors.onSurfaceVariant)};

  svg { color: ${tokens.colors.primary}; }
`;

function Preview({ theme }: { theme: ThemeDefinition }) {
	return (
		<Window style={themeVariables(theme) as CSSProperties} aria-hidden="true">
			<Side>
				<i />
				<i />
				<i />
				<i />
			</Side>
			<Chat>
				<Asked>Any ideas?</Asked>
				<Answer>Here are three.</Answer>
				<Lines>
					<i />
					<i />
					<i />
				</Lines>
				<Composer>
					<i />
				</Composer>
			</Chat>
		</Window>
	);
}

interface ThemePickerProps {
	/** The theme on screen now. */
	value: string;
	onChange: (themeId: string) => void;
}

/** Every theme as a small window of the app, drawn with the theme itself. */
export function ThemePicker({ value, onChange }: ThemePickerProps) {
	return (
		<Grid role="radiogroup" aria-label="Theme">
			{THEMES.map((theme) => {
				const active = theme.id === value;
				return (
					<Option
						key={theme.id}
						type="button"
						role="radio"
						aria-checked={active}
						aria-label={`${theme.name}: ${theme.tagline}`}
						onClick={() => onChange(theme.id)}
					>
						<Frame $active={active}>
							<Preview theme={theme} />
						</Frame>
						<Name $active={active}>
							{theme.name}
							{active && <Icon name="check" size={16} />}
						</Name>
					</Option>
				);
			})}
		</Grid>
	);
}
