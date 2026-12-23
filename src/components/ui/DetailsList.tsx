import { tokens } from "@/theme/tokens";
import type { ReactNode } from "react";
import styled from "styled-components";

/* Facts most people never need, one click away for those who do. */
const Wrap = styled.details`
  color: ${tokens.colors.onSurfaceVariant};
  font-size: ${tokens.typography.fontSize.base};

  summary {
    width: fit-content;
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    cursor: pointer;
    list-style: none;
  }
  summary::-webkit-details-marker { display: none; }
  summary::before {
    content: "";
    width: 7px;
    height: 7px;
    border: solid currentColor;
    border-width: 1.5px 1.5px 0 0;
    transform: rotate(45deg);
    transition: transform ${tokens.transitions.fast};
  }
  &[open] summary::before { transform: rotate(135deg); }
  summary:hover { color: ${tokens.colors.onSurface}; }

  dl > div {
    display: flex;
    justify-content: space-between;
    gap: 1.5rem;
    padding: 0.75rem 0;
    border-bottom: 1px solid ${tokens.colors.outlineVariant};
  }
  dl > div:last-child { border-bottom: none; }
  dt { flex-shrink: 0; }
  dd {
    min-width: 0;
    text-align: right;
    overflow-wrap: anywhere;
    color: ${tokens.colors.onSurface};
  }
`;

interface DetailsListProps {
	title: string;
	rows: [label: string, value: string][];
	/** Shown under the rows, e.g. a button to change them. */
	children?: ReactNode;
}

export function DetailsList({ title, rows, children }: DetailsListProps) {
	return (
		<Wrap>
			<summary>{title}</summary>
			<dl>
				{rows.map(([label, value]) => (
					<div key={label}>
						<dt>{label}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
			{children}
		</Wrap>
	);
}
